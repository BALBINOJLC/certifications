<?php

namespace App\SII;

use Exception;

/**
 * SII Token Service
 * Replaces \sasco\LibreDTE\Sii\Autenticacion::getToken()
 *
 * Gets authentication token from SII using SOAP web services.
 * Process: Get seed → Sign seed with certificate → Exchange for token
 */
class TokenService
{
    /**
     * Get SII authentication token
     */
    public static function getToken(string $pfxContent, string $pfxPassword): string
    {
        // Step 1: Get seed from SII
        $seed = self::getSeed();

        // Step 2: Sign the seed with certificate
        $signer = new XmlSigner($pfxContent, $pfxPassword);
        $signedSeed = $signer->signSeed($seed);

        // Step 3: Exchange signed seed for token
        $token = self::exchangeToken($signedSeed);

        if (!$token) {
            throw new Exception('Error al obtener token del SII');
        }

        return $token;
    }

    public static function getTokenFromFile(string $pfxPath, string $pfxPassword): string
    {
        $content = file_get_contents($pfxPath);
        return self::getToken($content, $pfxPassword);
    }

    public static function getTokenFromBase64(string $pfxBase64, string $pfxPassword): string
    {
        $content = base64_decode($pfxBase64);
        return self::getToken($content, $pfxPassword);
    }

    private static function getSeed(): string
    {
        $url = SiiEnvironment::getUrl('auth');

        $soapBody = '<?xml version="1.0" encoding="UTF-8"?>'
            . '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">'
            . '<soapenv:Header/>'
            . '<soapenv:Body>'
            . '<getSeed/>'
            . '</soapenv:Body>'
            . '</soapenv:Envelope>';

        $response = self::soapRequest($url, $soapBody, 'getSeed');

        $xml = new \SimpleXMLElement($response);
        $xml->registerXPathNamespace('SII', 'http://www.sii.cl/XMLSchema');

        $state = (string)($xml->xpath('//SII:RESP_HDR/SII:ESTADO')[0] ?? '');
        if ($state !== '00') {
            throw new Exception("Error al obtener semilla SII. Estado: {$state}");
        }

        $seed = (string)($xml->xpath('//SII:RESP_BODY/SII:SEMILLA')[0] ?? '');
        if (empty($seed)) {
            throw new Exception('Semilla vacía del SII');
        }

        return $seed;
    }

    private static function exchangeToken(string $signedSeed): string
    {
        $url = SiiEnvironment::getUrl('token');

        $soapBody = '<?xml version="1.0" encoding="UTF-8"?>'
            . '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">'
            . '<soapenv:Header/>'
            . '<soapenv:Body>'
            . '<getToken>'
            . '<pszXml><![CDATA[' . $signedSeed . ']]></pszXml>'
            . '</getToken>'
            . '</soapenv:Body>'
            . '</soapenv:Envelope>';

        $response = self::soapRequest($url, $soapBody, 'getToken');

        $xml = new \SimpleXMLElement($response);
        $xml->registerXPathNamespace('SII', 'http://www.sii.cl/XMLSchema');

        $state = (string)($xml->xpath('//SII:RESP_HDR/SII:ESTADO')[0] ?? '');
        if ($state !== '00') {
            throw new Exception("Error al obtener token SII. Estado: {$state}");
        }

        $token = (string)($xml->xpath('//SII:RESP_BODY/SII:TOKEN')[0] ?? '');
        if (empty($token)) {
            throw new Exception('Token vacío del SII');
        }

        return $token;
    }

    private static function soapRequest(string $url, string $body, string $action): string
    {
        $ch = curl_init();
        curl_setopt_array($ch, [
            CURLOPT_URL => $url,
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $body,
            CURLOPT_HTTPHEADER => [
                'Content-Type: text/xml; charset=utf-8',
                'SOAPAction: "' . $action . '"',
            ],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_SSL_VERIFYPEER => false,
            CURLOPT_TIMEOUT => 30,
        ]);

        $response = curl_exec($ch);
        $error = curl_error($ch);
        curl_close($ch);

        if ($error) {
            throw new Exception("Error SOAP al comunicar con SII: {$error}");
        }

        // Extract body from SOAP envelope
        if (preg_match('/<(?:soap|soapenv):Body[^>]*>(.*)<\/(?:soap|soapenv):Body>/s', $response, $matches)) {
            return $matches[1];
        }

        return $response;
    }
}
