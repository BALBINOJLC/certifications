<?php

namespace App\SII\Certifications;

use App\SII\DteBuilder;
use App\SII\FolioReader;
use App\SII\XmlSigner;
use App\SII\SiiEnvironment;

/**
 * Dispatch Guide Certification Set Builder
 * Migrated from: PACKAGE-SII-WASABIL/actions/certificationsGuideSet.php
 *
 * Document types: 52 (Guía de Despacho)
 */
class GuideSetBuilder extends AbstractSetBuilder
{
    protected string $type = 'GD';
    protected array $dteTypes = [52];

    public function build(
        array $emisor,
        array $folios,
        array $detalleDte,
        string $caseTest,
        string $fchResol,
        int $nroResol,
        XmlSigner $signer
    ): string {
        SiiEnvironment::set(SiiEnvironment::CERTIFICATION);

        $dteXmls = [];

        // CASO 1: Guía de Despacho
        $dteXmls[] = DteBuilder::buildDte([
            'Encabezado' => [
                'IdDoc' => [
                    'TipoDTE' => 52,
                    'Folio' => $folios[52]['NroFolio'],
                    'IndTraslado' => 1, // Operación constituye venta
                ],
                'Emisor' => $this->buildEmisor($emisor),
                'Receptor' => $this->buildReceptorSII(),
                'Transporte' => [
                    'Patente' => 'ABCD12',
                    'RUTTrans' => $emisor['RUTEmisor'],
                    'DirDest' => 'Alonso Ovalle 680',
                    'CmnaDest' => 'Santiago',
                ],
            ],
            'Detalle' => [
                ['NmbItem' => 'Producto 1', 'QtyItem' => $detalleDte[52][0]['QtyItem'] ?? 1, 'PrcItem' => $detalleDte[52][0]['PrcItem'] ?? 1000],
            ],
            'Referencia' => ['TpoDocRef' => 'SET', 'FolioRef' => $caseTest . '-1', 'RazonRef' => 'CASO ' . $caseTest . '-1'],
        ], new FolioReader($folios[52]['xml']), $signer);

        // CASO 2: Segunda guía
        $dteXmls[] = DteBuilder::buildDte([
            'Encabezado' => [
                'IdDoc' => [
                    'TipoDTE' => 52,
                    'Folio' => $folios[52]['NroFolio'] + 1,
                    'IndTraslado' => 1,
                ],
                'Emisor' => $this->buildEmisor($emisor),
                'Receptor' => $this->buildReceptorSII(),
                'Transporte' => [
                    'Patente' => 'ABCD12',
                    'RUTTrans' => $emisor['RUTEmisor'],
                    'DirDest' => 'Alonso Ovalle 680',
                    'CmnaDest' => 'Santiago',
                ],
            ],
            'Detalle' => [
                ['NmbItem' => 'Producto 2', 'QtyItem' => $detalleDte[52][1]['QtyItem'] ?? 2, 'PrcItem' => $detalleDte[52][1]['PrcItem'] ?? 500],
            ],
            'Referencia' => ['TpoDocRef' => 'SET', 'FolioRef' => $caseTest . '-2', 'RazonRef' => 'CASO ' . $caseTest . '-2'],
        ], new FolioReader($folios[52]['xml']), $signer);

        return DteBuilder::buildEnvioDte(
            $dteXmls,
            $emisor['RUTEmisor'],
            $signer->getOwnerRut(),
            $fchResol,
            $nroResol,
            $signer
        );
    }
}
