<?php

namespace App\SII\Helpers;

use DOMDocument;
use DOMElement;

class XmlHelper
{
    public static function ensureUtf8(string $xml): string
    {
        if (!preg_match('/encoding\s*=\s*["\']UTF-8["\']/i', $xml)) {
            if (!preg_match('/<\?xml/i', $xml)) {
                $xml = '<?xml version="1.0" encoding="UTF-8"?>' . $xml;
            } else {
                $xml = preg_replace(
                    '/<\?xml([^>]*?)\?>/i',
                    '<?xml$1 encoding="UTF-8"?>',
                    $xml
                );
            }
        }
        if (!mb_check_encoding($xml, 'UTF-8')) {
            $xml = mb_convert_encoding($xml, 'UTF-8', 'LATIN1');
        }
        return $xml;
    }

    public static function arrayToXml(array $data, DOMDocument $doc, ?DOMElement $parent = null): DOMElement
    {
        $root = $parent ?? $doc->documentElement;

        foreach ($data as $key => $value) {
            if (is_array($value)) {
                if (array_is_list($value)) {
                    foreach ($value as $item) {
                        if (is_array($item)) {
                            $element = $doc->createElement($key);
                            self::arrayToXml($item, $doc, $element);
                            $root->appendChild($element);
                        } else {
                            $element = $doc->createElement($key, htmlspecialchars((string)$item));
                            $root->appendChild($element);
                        }
                    }
                } else {
                    $element = $doc->createElement($key);
                    self::arrayToXml($value, $doc, $element);
                    $root->appendChild($element);
                }
            } else {
                $element = $doc->createElement($key, htmlspecialchars((string)$value));
                $root->appendChild($element);
            }
        }

        return $root;
    }

    public static function createDocument(string $rootElement, ?string $namespace = null): DOMDocument
    {
        $doc = new DOMDocument('1.0', 'UTF-8');
        $doc->formatOutput = true;

        if ($namespace) {
            $root = $doc->createElementNS($namespace, $rootElement);
        } else {
            $root = $doc->createElement($rootElement);
        }
        $doc->appendChild($root);

        return $doc;
    }

    public static function loadXml(string $xml): DOMDocument
    {
        $doc = new DOMDocument();
        $doc->loadXML(self::ensureUtf8($xml));
        return $doc;
    }
}
