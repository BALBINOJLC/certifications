<?php

namespace App\SII;

use DOMDocument;
use DOMElement;
use Exception;

/**
 * XML Digital Signature for SII documents.
 * Replaces \sasco\LibreDTE\FirmaElectronica
 *
 * Uses OpenSSL to read PFX certificates and sign XML documents
 * following the xmldsig standard required by SII Chile.
 */
class XmlSigner
{
    private string $privateKey;
    private string $publicKey;
    private string $certificate;
    private array $certData;

    public function __construct(string $pfxContent, string $password)
    {
        $certs = [];
        if (!openssl_pkcs12_read($pfxContent, $certs, $password)) {
            throw new Exception('Error al leer el certificado PFX: ' . openssl_error_string());
        }

        $this->privateKey = $certs['pkey'];
        $this->certificate = $certs['cert'];
        $this->publicKey = openssl_pkey_get_details(openssl_pkey_get_public($this->certificate))['key'];
        $this->certData = openssl_x509_parse($this->certificate);
    }

    public static function fromFile(string $pfxPath, string $password): self
    {
        $content = file_get_contents($pfxPath);
        if ($content === false) {
            throw new Exception("No se pudo leer el archivo PFX: {$pfxPath}");
        }
        return new self($content, $password);
    }

    public static function fromBase64(string $pfxBase64, string $password): self
    {
        $content = base64_decode($pfxBase64);
        if ($content === false) {
            throw new Exception('Error al decodificar el PFX base64');
        }
        return new self($content, $password);
    }

    public function getOwnerRut(): ?string
    {
        $serialNumber = $this->certData['subject']['serialNumber'] ?? null;
        return $serialNumber;
    }

    public function getOwnerName(): string
    {
        return $this->certData['subject']['CN'] ?? '';
    }

    public function getExpirationDate(): \DateTime
    {
        $timestamp = $this->certData['validTo_time_t'];
        return (new \DateTime())->setTimestamp($timestamp);
    }

    public function getIssuedDate(): \DateTime
    {
        $timestamp = $this->certData['validFrom_time_t'];
        return (new \DateTime())->setTimestamp($timestamp);
    }

    public function isExpired(): bool
    {
        return $this->getExpirationDate() < new \DateTime();
    }

    public function getModulus(): string
    {
        $details = openssl_pkey_get_details(openssl_pkey_get_private($this->privateKey));
        return base64_encode($details['rsa']['n']);
    }

    public function getExponent(): string
    {
        $details = openssl_pkey_get_details(openssl_pkey_get_private($this->privateKey));
        return base64_encode($details['rsa']['e']);
    }

    public function getCertificateX509(): string
    {
        $cert = str_replace(['-----BEGIN CERTIFICATE-----', '-----END CERTIFICATE-----', "\r", "\n"], '', $this->certificate);
        return $cert;
    }

    /**
     * Sign an XML string using xmldsig
     */
    public function signXml(string $xml, string $referenceId = ''): string
    {
        $doc = new DOMDocument();
        $doc->loadXML($xml);

        return $this->signDocument($doc, $referenceId);
    }

    /**
     * Sign a DOMDocument
     */
    public function signDocument(DOMDocument $doc, string $referenceId = ''): string
    {
        $digestValue = $this->calculateDigest($doc, $referenceId);

        // Build SignedInfo
        $signedInfo = $this->buildSignedInfo($digestValue, $referenceId);

        // Sign the SignedInfo
        $signedInfoDoc = new DOMDocument();
        $signedInfoDoc->loadXML($signedInfo);
        $c14n = $signedInfoDoc->documentElement->C14N();

        if (!openssl_sign($c14n, $signature, $this->privateKey, OPENSSL_ALGO_SHA1)) {
            throw new Exception('Error al firmar XML: ' . openssl_error_string());
        }
        $signatureValue = base64_encode($signature);

        // Build complete Signature element
        $signatureXml = '<Signature xmlns="http://www.w3.org/2000/09/xmldsig#">'
            . $signedInfo
            . '<SignatureValue>' . wordwrap($signatureValue, 76, "\n", true) . '</SignatureValue>'
            . '<KeyInfo>'
            . '<KeyValue>'
            . '<RSAKeyValue>'
            . '<Modulus>' . wordwrap($this->getModulus(), 76, "\n", true) . '</Modulus>'
            . '<Exponent>' . $this->getExponent() . '</Exponent>'
            . '</RSAKeyValue>'
            . '</KeyValue>'
            . '<X509Data>'
            . '<X509Certificate>' . wordwrap($this->getCertificateX509(), 76, "\n", true) . '</X509Certificate>'
            . '</X509Data>'
            . '</KeyInfo>'
            . '</Signature>';

        // Insert signature into document
        $xml = $doc->saveXML();
        $rootTag = $doc->documentElement->tagName;

        // Insert before closing tag of root element
        $xml = str_replace("</{$rootTag}>", $signatureXml . "</{$rootTag}>", $xml);

        return $xml;
    }

    private function calculateDigest(DOMDocument $doc, string $referenceId): string
    {
        if ($referenceId) {
            // Find element by ID
            $xpath = new \DOMXPath($doc);
            $nodes = $xpath->query("//*[@ID='{$referenceId}']");
            if ($nodes->length > 0) {
                $c14n = $nodes->item(0)->C14N();
            } else {
                $c14n = $doc->documentElement->C14N();
            }
        } else {
            $c14n = $doc->documentElement->C14N();
        }

        return base64_encode(sha1($c14n, true));
    }

    private function buildSignedInfo(string $digestValue, string $referenceId): string
    {
        $uri = $referenceId ? "#{$referenceId}" : '';

        return '<SignedInfo xmlns="http://www.w3.org/2000/09/xmldsig#">'
            . '<CanonicalizationMethod Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"/>'
            . '<SignatureMethod Algorithm="http://www.w3.org/2000/09/xmldsig#rsa-sha1"/>'
            . '<Reference URI="' . $uri . '">'
            . '<Transforms>'
            . '<Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"/>'
            . '</Transforms>'
            . '<DigestMethod Algorithm="http://www.w3.org/2000/09/xmldsig#sha1"/>'
            . '<DigestValue>' . $digestValue . '</DigestValue>'
            . '</Reference>'
            . '</SignedInfo>';
    }

    /**
     * Sign a seed for SII token authentication
     */
    public function signSeed(string $seed): string
    {
        $xml = '<getToken>'
            . '<item>'
            . '<Semilla>' . $seed . '</Semilla>'
            . '</item>'
            . '</getToken>';

        return $this->signXml($xml);
    }
}
