<?php

namespace App\SII;

use App\SII\Helpers\XmlHelper;
use App\SII\Helpers\MontoHelper;
use DOMDocument;
use Exception;

/**
 * DTE Document Builder
 * Replaces \sasco\LibreDTE\Sii\Dte and \sasco\LibreDTE\Sii\EnvioDte
 *
 * Builds Chilean electronic tax documents (DTE) in XML format,
 * stamps them with CAF folios, and signs them with digital certificate.
 */
class DteBuilder
{
    const SII_NAMESPACE = 'http://www.sii.cl/SiiDte';

    /**
     * Build a single DTE document XML
     */
    public static function buildDte(array $dteData, FolioReader $folio, XmlSigner $signer): string
    {
        $tipoDte = $dteData['Encabezado']['IdDoc']['TipoDTE'];
        $folioNum = $dteData['Encabezado']['IdDoc']['Folio'];
        $docId = "T{$tipoDte}F{$folioNum}";

        // Calculate totals
        $detalle = $dteData['Detalle'] ?? [];
        $totals = self::calculateTotals($tipoDte, $detalle);

        // Build document structure
        $documento = [
            'Encabezado' => array_merge_recursive($dteData['Encabezado'], [
                'IdDoc' => [
                    'FchEmis' => date('Y-m-d'),
                ],
                'Totales' => $totals,
            ]),
            'Detalle' => self::buildDetalle($tipoDte, $detalle),
        ];

        if (isset($dteData['Referencia'])) {
            $documento['Referencia'] = $dteData['Referencia'];
        }

        if (isset($dteData['Encabezado']['Transporte'])) {
            $documento['Encabezado']['Transporte'] = $dteData['Encabezado']['Transporte'];
        }

        // Build DTE XML
        $xml = '<?xml version="1.0" encoding="UTF-8"?>'
            . '<DTE version="1.0" xmlns="' . self::SII_NAMESPACE . '">'
            . '<Documento ID="' . $docId . '">'
            . self::arrayToSiiXml($documento)
            . '</Documento>'
            . '</DTE>';

        // Generate timbre (stamp with CAF)
        $timbreData = [
            'RUTEmisor' => $dteData['Encabezado']['Emisor']['RUTEmisor'],
            'TipoDTE' => $tipoDte,
            'Folio' => $folioNum,
            'FchEmis' => date('Y-m-d'),
            'RUTRecep' => $dteData['Encabezado']['Receptor']['RUTRecep'],
            'RznSocRecep' => $dteData['Encabezado']['Receptor']['RznSocRecep'] ?? '',
            'MntTotal' => $totals['MntTotal'] ?? 0,
            'NmbItem' => $detalle[0]['NmbItem'] ?? '',
        ];

        $timbre = $folio->generateTimbre($timbreData);

        // Insert timbre before </Documento>
        $xml = str_replace('</Documento>', $timbre . '</Documento>', $xml);

        // Sign the document
        $xml = $signer->signXml($xml, $docId);

        return $xml;
    }

    /**
     * Build EnvioDTE XML (wrapper for sending multiple DTEs to SII)
     */
    public static function buildEnvioDte(
        array $dteXmls,
        string $rutEmisor,
        string $rutEnvia,
        string $fchResol,
        int $nroResol,
        XmlSigner $signer
    ): string {
        $setId = 'SetDoc_' . date('YmdHis');

        $dtesContent = '';
        foreach ($dteXmls as $dteXml) {
            // Extract just the DTE content (without XML declaration)
            $dteXml = preg_replace('/<\?xml[^>]*\?>/', '', $dteXml);
            $dtesContent .= $dteXml;
        }

        $caratula = '<Caratula version="1.0">'
            . '<RutEmisor>' . $rutEmisor . '</RutEmisor>'
            . '<RutEnvia>' . $rutEnvia . '</RutEnvia>'
            . '<RutReceptor>60803000-K</RutReceptor>'
            . '<FchResol>' . $fchResol . '</FchResol>'
            . '<NroResol>' . $nroResol . '</NroResol>'
            . '<TmstFirmaEnv>' . date('Y-m-d\TH:i:s') . '</TmstFirmaEnv>'
            . '</Caratula>';

        $xml = '<?xml version="1.0" encoding="UTF-8"?>'
            . '<EnvioDTE version="1.0" xmlns="' . self::SII_NAMESPACE . '" '
            . 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
            . '<SetDTE ID="' . $setId . '">'
            . $caratula
            . $dtesContent
            . '</SetDTE>'
            . '</EnvioDTE>';

        // Sign the EnvioDTE
        $xml = $signer->signXml($xml, $setId);

        return $xml;
    }

    private static function calculateTotals(int $tipoDte, array $detalle): array
    {
        $neto = 0;
        foreach ($detalle as $item) {
            $qty = $item['QtyItem'] ?? 1;
            $price = $item['PrcItem'] ?? 0;
            $neto += MontoHelper::calculateMontoItem($qty, $price);
        }

        // Exempt document types
        $exentos = [34, 41];
        if (in_array($tipoDte, $exentos)) {
            return [
                'MntExe' => $neto,
                'MntTotal' => $neto,
            ];
        }

        $iva = MontoHelper::calculateIva($neto);

        $totals = [
            'MntNeto' => $neto,
            'TasaIVA' => SiiEnvironment::getIVA(),
            'IVA' => $iva,
            'MntTotal' => $neto + $iva,
        ];

        // Purchase invoice (FDC) has additional tax
        if ($tipoDte === 46) {
            $totals['ImptoReten'] = [
                'TipoImp' => 15,
                'TasaImp' => SiiEnvironment::getIVA(),
                'MontoImp' => $iva,
            ];
        }

        return $totals;
    }

    private static function buildDetalle(int $tipoDte, array $items): array
    {
        $result = [];
        $nroLinDet = 1;

        foreach ($items as $item) {
            $qty = $item['QtyItem'] ?? 1;
            $price = $item['PrcItem'] ?? 0;
            $monto = MontoHelper::calculateMontoItem($qty, $price);

            $det = [
                'NroLinDet' => $nroLinDet++,
                'NmbItem' => $item['NmbItem'] ?? 'Item',
                'QtyItem' => $qty,
                'PrcItem' => $price,
                'MontoItem' => $monto,
            ];

            if (isset($item['CodImpAdic'])) {
                $det['CodImpAdic'] = $item['CodImpAdic'];
            }

            if (isset($item['IndExe'])) {
                $det['IndExe'] = $item['IndExe'];
            }

            $result[] = $det;
        }

        return $result;
    }

    private static function arrayToSiiXml(array $data, int $indent = 0): string
    {
        $xml = '';
        foreach ($data as $key => $value) {
            if (is_array($value)) {
                if (array_is_list($value)) {
                    foreach ($value as $item) {
                        if (is_array($item)) {
                            $xml .= "<{$key}>" . self::arrayToSiiXml($item, $indent + 1) . "</{$key}>";
                        } else {
                            $xml .= "<{$key}>" . htmlspecialchars((string)$item) . "</{$key}>";
                        }
                    }
                } else {
                    $xml .= "<{$key}>" . self::arrayToSiiXml($value, $indent + 1) . "</{$key}>";
                }
            } else {
                $xml .= "<{$key}>" . htmlspecialchars((string)$value) . "</{$key}>";
            }
        }
        return $xml;
    }
}
