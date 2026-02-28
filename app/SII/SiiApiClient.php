<?php

namespace App\SII;

use Exception;

/**
 * SII API Client
 * Replaces direct SII API calls from wasabil-api SIIApiService
 *
 * Handles DTE upload to SII and status queries.
 */
class SiiApiClient
{
    /**
     * Upload DTE XML to SII
     */
    public static function uploadDte(
        string $xml,
        string $token,
        string $rutEmisor,
        string $rutEnvia
    ): array {
        $url = SiiEnvironment::getUrl('dte');

        $boundary = 'SII_' . uniqid();
        $fileName = 'envio_' . date('YmdHis') . '.xml';

        $body = "--{$boundary}\r\n"
            . "Content-Disposition: form-data; name=\"rutSender\"\r\n\r\n"
            . str_replace('-', '', $rutEnvia) . "\r\n"
            . "--{$boundary}\r\n"
            . "Content-Disposition: form-data; name=\"rutCompany\"\r\n\r\n"
            . str_replace('-', '', $rutEmisor) . "\r\n"
            . "--{$boundary}\r\n"
            . "Content-Disposition: form-data; name=\"archivo\"; filename=\"{$fileName}\"\r\n"
            . "Content-Type: text/xml\r\n\r\n"
            . $xml . "\r\n"
            . "--{$boundary}--\r\n";

        $ch = curl_init();
        curl_setopt_array($ch, [
            CURLOPT_URL => $url,
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $body,
            CURLOPT_HTTPHEADER => [
                "Content-Type: multipart/form-data; boundary={$boundary}",
                "Cookie: TOKEN={$token}",
            ],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_SSL_VERIFYPEER => false,
            CURLOPT_TIMEOUT => 60,
        ]);

        $response = curl_exec($ch);
        $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $error = curl_error($ch);
        curl_close($ch);

        if ($error) {
            throw new Exception("Error al subir DTE al SII: {$error}");
        }

        // Parse response
        return self::parseUploadResponse($response);
    }

    /**
     * Query DTE status
     */
    public static function queryDteStatus(
        string $token,
        string $rutEmisor,
        int $tipoDte,
        int $folio
    ): array {
        $url = SiiEnvironment::getUrl('query_dte');

        [$rut, $dv] = Helpers\RutHelper::split($rutEmisor);

        $soapBody = '<?xml version="1.0" encoding="UTF-8"?>'
            . '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">'
            . '<soapenv:Header/>'
            . '<soapenv:Body>'
            . '<getEstDte>'
            . '<RutConsultante>' . $rut . '</RutConsultante>'
            . '<DvConsultante>' . $dv . '</DvConsultante>'
            . '<RutCompania>' . $rut . '</RutCompania>'
            . '<DvCompania>' . $dv . '</DvCompania>'
            . '<RutReceptor>60803000</RutReceptor>'
            . '<DvReceptor>K</DvReceptor>'
            . '<TipoDte>' . $tipoDte . '</TipoDte>'
            . '<FolioDte>' . $folio . '</FolioDte>'
            . '<FechaEmisionDte>' . date('Y-m-d') . '</FechaEmisionDte>'
            . '<MontoDte>0</MontoDte>'
            . '<Token>' . $token . '</Token>'
            . '</getEstDte>'
            . '</soapenv:Body>'
            . '</soapenv:Envelope>';

        $ch = curl_init();
        curl_setopt_array($ch, [
            CURLOPT_URL => $url,
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $soapBody,
            CURLOPT_HTTPHEADER => [
                'Content-Type: text/xml; charset=utf-8',
                'SOAPAction: ""',
            ],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_SSL_VERIFYPEER => false,
            CURLOPT_TIMEOUT => 30,
        ]);

        $response = curl_exec($ch);
        curl_close($ch);

        return self::parseSoapResponse($response);
    }

    /**
     * Query upload/track status
     */
    public static function queryTrackStatus(
        string $token,
        string $rutEmisor,
        string $trackId
    ): array {
        $url = SiiEnvironment::getUrl('query_up');

        [$rut, $dv] = Helpers\RutHelper::split($rutEmisor);

        $soapBody = '<?xml version="1.0" encoding="UTF-8"?>'
            . '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">'
            . '<soapenv:Header/>'
            . '<soapenv:Body>'
            . '<getEstUp>'
            . '<RutEmpresa>' . $rut . '</RutEmpresa>'
            . '<DvEmpresa>' . $dv . '</DvEmpresa>'
            . '<TrackId>' . $trackId . '</TrackId>'
            . '<Token>' . $token . '</Token>'
            . '</getEstUp>'
            . '</soapenv:Body>'
            . '</soapenv:Envelope>';

        $ch = curl_init();
        curl_setopt_array($ch, [
            CURLOPT_URL => $url,
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $soapBody,
            CURLOPT_HTTPHEADER => [
                'Content-Type: text/xml; charset=utf-8',
                'SOAPAction: ""',
            ],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_SSL_VERIFYPEER => false,
            CURLOPT_TIMEOUT => 30,
        ]);

        $response = curl_exec($ch);
        curl_close($ch);

        return self::parseSoapResponse($response);
    }

    private static function parseUploadResponse(string $response): array
    {
        if (preg_match('/TRACKID>(\d+)</i', $response, $matches)) {
            return [
                'success' => true,
                'trackId' => $matches[1],
            ];
        }

        $errorDetail = self::extractErrorDetail($response);

        if (preg_match('/STATUS>(\d+)</i', $response, $matches)) {
            return [
                'success' => false,
                'status' => $matches[1],
                'error' => $errorDetail,
            ];
        }

        return [
            'success' => false,
            'error' => $errorDetail ?: 'Respuesta inesperada del SII',
        ];
    }

    private static function extractErrorDetail(string $response): ?string
    {
        // Try GLOSA tag (common SII error format)
        if (preg_match('/GLOSA>([^<]+)</i', $response, $matches)) {
            return trim($matches[1]);
        }

        // Try DESC tag
        if (preg_match('/DESC>([^<]+)</i', $response, $matches)) {
            return trim($matches[1]);
        }

        // Try ERROR tag
        if (preg_match('/ERROR>([^<]+)</i', $response, $matches)) {
            return trim($matches[1]);
        }

        // Try DETALLE tag
        if (preg_match('/DETALLE>([^<]+)</i', $response, $matches)) {
            return trim($matches[1]);
        }

        return null;
    }

    private static function parseSoapResponse(string $response): array
    {
        try {
            // Remove SOAP envelope
            if (preg_match('/<(?:soap|soapenv):Body[^>]*>(.*)<\/(?:soap|soapenv):Body>/s', $response, $matches)) {
                $body = $matches[1];
            } else {
                $body = $response;
            }

            $xml = @simplexml_load_string($body);
            if (!$xml) {
                return ['raw' => $response];
            }

            return json_decode(json_encode($xml), true);
        } catch (\Throwable $e) {
            return ['raw' => $response, 'error' => $e->getMessage()];
        }
    }
}
