<?php

namespace App\SII\Certifications;

use App\SII\XmlSigner;
use App\SII\SiiEnvironment;

/**
 * Purchase Book (Libro de Compras) Builder
 * Migrated from: PACKAGE-SII-WASABIL/actions/certificationsBookPurchase.php
 */
class PurchaseBookBuilder extends AbstractSetBuilder
{
    protected string $type = 'PURCHASE_BOOK';

    public function build(
        string $rutEmisor,
        string $periodo,
        array $documentos,
        string $fchResol,
        int $nroResol,
        XmlSigner $signer
    ): string {
        SiiEnvironment::set(SiiEnvironment::CERTIFICATION);

        $bookId = 'LibroCompras_' . str_replace('-', '', $periodo);

        $xml = '<?xml version="1.0" encoding="UTF-8"?>'
            . '<LibroCompraVenta xmlns="http://www.sii.cl/SiiDte" version="1.0">'
            . '<EnvioLibro ID="' . $bookId . '">'
            . '<Caratula>'
            . '<RutEmisorLibro>' . $rutEmisor . '</RutEmisorLibro>'
            . '<RutEnvia>' . $signer->getOwnerRut() . '</RutEnvia>'
            . '<PeriodoTributario>' . $periodo . '</PeriodoTributario>'
            . '<FchResol>' . $fchResol . '</FchResol>'
            . '<NroResol>' . $nroResol . '</NroResol>'
            . '<TipoOperacion>COMPRA</TipoOperacion>'
            . '<TipoLibro>ESPECIAL</TipoLibro>'
            . '<TipoEnvio>TOTAL</TipoEnvio>'
            . '</Caratula>'
            . '<ResumenPeriodo>';

        $byType = [];
        foreach ($documentos as $doc) {
            $type = $doc['TipoDTE'];
            if (!isset($byType[$type])) {
                $byType[$type] = ['count' => 0, 'neto' => 0, 'iva' => 0, 'total' => 0, 'exento' => 0];
            }
            $byType[$type]['count']++;
            $byType[$type]['neto'] += $doc['MntNeto'] ?? 0;
            $byType[$type]['iva'] += $doc['IVA'] ?? 0;
            $byType[$type]['total'] += $doc['MntTotal'] ?? 0;
            $byType[$type]['exento'] += $doc['MntExe'] ?? 0;
        }

        foreach ($byType as $tipo => $totales) {
            $xml .= '<TotalesPeriodo>'
                . '<TpoDoc>' . $tipo . '</TpoDoc>'
                . '<TotDoc>' . $totales['count'] . '</TotDoc>'
                . ($totales['exento'] ? '<TotMntExe>' . $totales['exento'] . '</TotMntExe>' : '')
                . ($totales['neto'] ? '<TotMntNeto>' . $totales['neto'] . '</TotMntNeto>' : '')
                . ($totales['iva'] ? '<TotMntIVA>' . $totales['iva'] . '</TotMntIVA>' : '')
                . '<TotMntTotal>' . $totales['total'] . '</TotMntTotal>'
                . '</TotalesPeriodo>';
        }

        $xml .= '</ResumenPeriodo>';

        foreach ($documentos as $doc) {
            $xml .= '<Detalle>'
                . '<TpoDoc>' . $doc['TipoDTE'] . '</TpoDoc>'
                . '<NroDoc>' . $doc['Folio'] . '</NroDoc>'
                . '<TasaImp>' . SiiEnvironment::getIVA() . '</TasaImp>'
                . '<FchDoc>' . ($doc['FchEmis'] ?? date('Y-m-d')) . '</FchDoc>'
                . '<RUTDoc>' . ($doc['RUTEmisor'] ?? '') . '</RUTDoc>'
                . '<RznSoc>' . htmlspecialchars($doc['RznSocEmisor'] ?? '') . '</RznSoc>'
                . ($doc['MntExe'] ?? 0 ? '<MntExe>' . $doc['MntExe'] . '</MntExe>' : '')
                . ($doc['MntNeto'] ?? 0 ? '<MntNeto>' . $doc['MntNeto'] . '</MntNeto>' : '')
                . ($doc['IVA'] ?? 0 ? '<MntIVA>' . $doc['IVA'] . '</MntIVA>' : '')
                . '<MntTotal>' . ($doc['MntTotal'] ?? 0) . '</MntTotal>'
                . '</Detalle>';
        }

        $xml .= '</EnvioLibro>'
            . '</LibroCompraVenta>';

        return $signer->signXml($xml, $bookId);
    }
}
