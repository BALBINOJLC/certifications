<?php

namespace App\SII;

use Exception;
use SimpleXMLElement;

/**
 * Folio/CAF Reader
 * Replaces \sasco\LibreDTE\Sii\Folios
 *
 * Reads CAF (Código de Autorización de Folios) XML files
 * provided by SII to authorize document number ranges.
 */
class FolioReader
{
    private SimpleXMLElement $xml;
    private int $from;
    private int $to;
    private int $dteType;
    private string $privateKey;
    private string $publicKey;

    public function __construct(string $cafXml)
    {
        $this->xml = new SimpleXMLElement($cafXml);
        $this->parse();
    }

    public static function fromFile(string $path): self
    {
        $content = file_get_contents($path);
        if ($content === false) {
            throw new Exception("No se pudo leer el archivo CAF: {$path}");
        }
        return new self($content);
    }

    public static function fromBase64(string $base64): self
    {
        $content = base64_decode($base64);
        return new self($content);
    }

    private function parse(): void
    {
        $da = $this->xml->CAF->DA ?? null;
        if (!$da) {
            throw new Exception('Formato CAF inválido: no se encontró DA');
        }

        $this->dteType = (int)($da->TD ?? 0);
        $this->from = (int)($da->RNG->D ?? 0);
        $this->to = (int)($da->RNG->H ?? 0);

        $rsaPk = $da->RSAPK ?? null;
        if ($rsaPk) {
            $modulus = (string)($rsaPk->M ?? '');
            $exponent = (string)($rsaPk->E ?? '');
            $this->publicKey = "-----BEGIN PUBLIC KEY-----\n"
                . chunk_split(base64_encode(
                    self::buildPublicKeyDer($modulus, $exponent)
                ), 64, "\n")
                . "-----END PUBLIC KEY-----";
        }

        $this->privateKey = (string)($this->xml->CAF->RSASK ?? '');
    }

    public function getDteType(): int
    {
        return $this->dteType;
    }

    public function getFrom(): int
    {
        return $this->from;
    }

    public function getTo(): int
    {
        return $this->to;
    }

    public function getQuantity(): int
    {
        return $this->to - $this->from + 1;
    }

    public function isFolioValid(int $folio): bool
    {
        return $folio >= $this->from && $folio <= $this->to;
    }

    public function getXml(): string
    {
        return $this->xml->asXML();
    }

    public function getCafXml(): string
    {
        return $this->xml->CAF->asXML();
    }

    /**
     * Generate the timbre (stamp) for a DTE document
     */
    public function generateTimbre(array $dteData): string
    {
        $dd = '<DD>'
            . '<RE>' . ($dteData['RUTEmisor'] ?? '') . '</RE>'
            . '<TD>' . ($dteData['TipoDTE'] ?? '') . '</TD>'
            . '<F>' . ($dteData['Folio'] ?? '') . '</F>'
            . '<FE>' . ($dteData['FchEmis'] ?? date('Y-m-d')) . '</FE>'
            . '<RR>' . ($dteData['RUTRecep'] ?? '') . '</RR>'
            . '<RSR>' . htmlspecialchars($dteData['RznSocRecep'] ?? '') . '</RSR>'
            . '<MNT>' . ($dteData['MntTotal'] ?? 0) . '</MNT>'
            . '<IT1>' . htmlspecialchars($dteData['NmbItem'] ?? '') . '</IT1>'
            . $this->getCafXml()
            . '<TSTED>' . date('Y-m-d\TH:i:s') . '</TSTED>'
            . '</DD>';

        // Sign the DD with CAF private key
        $privateKey = "-----BEGIN RSA PRIVATE KEY-----\n"
            . $this->privateKey
            . "\n-----END RSA PRIVATE KEY-----";

        openssl_sign($dd, $signature, $privateKey, OPENSSL_ALGO_SHA1);

        return '<TED version="1.0">'
            . $dd
            . '<FRMT algoritmo="SHA1withRSA">' . base64_encode($signature) . '</FRMT>'
            . '</TED>';
    }

    private static function buildPublicKeyDer(string $modulus, string $exponent): string
    {
        $modBytes = base64_decode($modulus);
        $expBytes = base64_decode($exponent);

        // ASN.1 DER encoding for RSA public key
        $modSeq = chr(0x02) . self::derLength(strlen($modBytes)) . $modBytes;
        $expSeq = chr(0x02) . self::derLength(strlen($expBytes)) . $expBytes;
        $rsaKey = chr(0x30) . self::derLength(strlen($modSeq . $expSeq)) . $modSeq . $expSeq;

        $bitString = chr(0x03) . self::derLength(strlen($rsaKey) + 1) . chr(0x00) . $rsaKey;

        // RSA OID
        $oid = chr(0x06) . chr(0x09) . chr(0x2a) . chr(0x86) . chr(0x48) . chr(0x86)
            . chr(0xf7) . chr(0x0d) . chr(0x01) . chr(0x01) . chr(0x01);
        $nullVal = chr(0x05) . chr(0x00);
        $algId = chr(0x30) . self::derLength(strlen($oid . $nullVal)) . $oid . $nullVal;

        return chr(0x30) . self::derLength(strlen($algId . $bitString)) . $algId . $bitString;
    }

    private static function derLength(int $length): string
    {
        if ($length < 0x80) {
            return chr($length);
        }
        $bytes = '';
        $temp = $length;
        while ($temp > 0) {
            $bytes = chr($temp & 0xFF) . $bytes;
            $temp >>= 8;
        }
        return chr(0x80 | strlen($bytes)) . $bytes;
    }
}
