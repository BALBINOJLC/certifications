<?php

namespace App\SII\Certifications;

use App\SII\XmlSigner;
use App\SII\SiiEnvironment;

/**
 * Interchange DTE Certification Builder
 * Migrated from: PACKAGE-SII-WASABIL/actions/certificationsInterchangeDte.php
 *
 * Handles the document interchange process for certification.
 */
class InterchangeBuilder extends AbstractSetBuilder
{
    protected string $type = 'INTERCHANGE';
    protected array $dteTypes = [];

    /**
     * Build RecepcionDTE XML (acknowledge receipt of documents)
     */
    public function buildRecepcionDte(
        string $rutEmisor,
        string $rutRecep,
        array $documents,
        XmlSigner $signer
    ): string {
        $recepcion = '<?xml version="1.0" encoding="UTF-8"?>'
            . '<RespuestaDTE version="1.0" xmlns="http://www.sii.cl/SiiDte">'
            . '<Resultado ID="Recepcion_' . date('YmdHis') . '">'
            . '<Caratula version="1.0">'
            . '<RutResponde>' . $rutRecep . '</RutResponde>'
            . '<RutRecibe>' . $rutEmisor . '</RutRecibe>'
            . '<IdRespuesta>1</IdRespuesta>'
            . '<NroDetalles>' . count($documents) . '</NroDetalles>'
            . '<TmstFirmaResp>' . date('Y-m-d\TH:i:s') . '</TmstFirmaResp>'
            . '</Caratula>';

        foreach ($documents as $doc) {
            $recepcion .= '<RecepcionDTE>'
                . '<TipoDTE>' . $doc['TipoDTE'] . '</TipoDTE>'
                . '<Folio>' . $doc['Folio'] . '</Folio>'
                . '<FchEmis>' . $doc['FchEmis'] . '</FchEmis>'
                . '<RUTEmisor>' . $doc['RUTEmisor'] . '</RUTEmisor>'
                . '<RUTRecep>' . $doc['RUTRecep'] . '</RUTRecep>'
                . '<MntTotal>' . $doc['MntTotal'] . '</MntTotal>'
                . '<EstadoRecepDTE>0</EstadoRecepDTE>'
                . '<RecepDTEGlosa>Documento recibido OK</RecepDTEGlosa>'
                . '</RecepcionDTE>';
        }

        $recepcion .= '</Resultado>'
            . '</RespuestaDTE>';

        return $signer->signXml($recepcion);
    }

    /**
     * Build EnvioRecibos XML (commercial acknowledgment)
     */
    public function buildEnvioRecibos(
        string $rutEmisor,
        string $rutRecep,
        array $documents,
        XmlSigner $signer
    ): string {
        $envio = '<?xml version="1.0" encoding="UTF-8"?>'
            . '<EnvioRecibos version="1.0" xmlns="http://www.sii.cl/SiiDte">'
            . '<SetRecibos ID="SetRecibos_' . date('YmdHis') . '">'
            . '<Caratula version="1.0">'
            . '<RutResponde>' . $rutRecep . '</RutResponde>'
            . '<RutRecibe>' . $rutEmisor . '</RutRecibe>'
            . '<TmstFirmaEnv>' . date('Y-m-d\TH:i:s') . '</TmstFirmaEnv>'
            . '</Caratula>';

        foreach ($documents as $doc) {
            $envio .= '<Recibo>'
                . '<DocumentoRecibo>'
                . '<TipoDoc>' . $doc['TipoDTE'] . '</TipoDoc>'
                . '<Folio>' . $doc['Folio'] . '</Folio>'
                . '<FchEmis>' . $doc['FchEmis'] . '</FchEmis>'
                . '<RUTEmisor>' . $doc['RUTEmisor'] . '</RUTEmisor>'
                . '<RUTRecep>' . $doc['RUTRecep'] . '</RUTRecep>'
                . '<MntTotal>' . $doc['MntTotal'] . '</MntTotal>'
                . '<Recinto>Casa Matriz</Recinto>'
                . '<RutFirma>' . $signer->getOwnerRut() . '</RutFirma>'
                . '<Declaracion>El acuse de recibo que se declara en este acto, da cuenta de la recepcion de mercaderias o servicio prestado</Declaracion>'
                . '<TmstFirmaRecibo>' . date('Y-m-d\TH:i:s') . '</TmstFirmaRecibo>'
                . '</DocumentoRecibo>'
                . '</Recibo>';
        }

        $envio .= '</SetRecibos>'
            . '</EnvioRecibos>';

        return $signer->signXml($envio);
    }

    /**
     * Build ResultadoDTE XML (approve/reject)
     */
    public function buildResultadoDte(
        string $rutEmisor,
        string $rutRecep,
        array $documents,
        XmlSigner $signer,
        bool $approved = true
    ): string {
        $estado = $approved ? 0 : 2;
        $glosa = $approved ? 'Documento aprobado' : 'Documento rechazado';

        $resultado = '<?xml version="1.0" encoding="UTF-8"?>'
            . '<RespuestaDTE version="1.0" xmlns="http://www.sii.cl/SiiDte">'
            . '<Resultado ID="Resultado_' . date('YmdHis') . '">'
            . '<Caratula version="1.0">'
            . '<RutResponde>' . $rutRecep . '</RutResponde>'
            . '<RutRecibe>' . $rutEmisor . '</RutRecibe>'
            . '<IdRespuesta>2</IdRespuesta>'
            . '<NroDetalles>' . count($documents) . '</NroDetalles>'
            . '<TmstFirmaResp>' . date('Y-m-d\TH:i:s') . '</TmstFirmaResp>'
            . '</Caratula>';

        foreach ($documents as $doc) {
            $resultado .= '<ResultadoDTE>'
                . '<TipoDTE>' . $doc['TipoDTE'] . '</TipoDTE>'
                . '<Folio>' . $doc['Folio'] . '</Folio>'
                . '<FchEmis>' . $doc['FchEmis'] . '</FchEmis>'
                . '<RUTEmisor>' . $doc['RUTEmisor'] . '</RUTEmisor>'
                . '<RUTRecep>' . $doc['RUTRecep'] . '</RUTRecep>'
                . '<MntTotal>' . $doc['MntTotal'] . '</MntTotal>'
                . '<CodEnvio>1</CodEnvio>'
                . '<EstadoDTE>' . $estado . '</EstadoDTE>'
                . '<EstadoDTEGlosa>' . $glosa . '</EstadoDTEGlosa>'
                . '</ResultadoDTE>';
        }

        $resultado .= '</Resultado>'
            . '</RespuestaDTE>';

        return $signer->signXml($resultado);
    }
}
