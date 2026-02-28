<?php

namespace App\SII;

class SiiEnvironment
{
    const CERTIFICATION = 'certification';
    const PRODUCTION = 'production';

    // SII WSDL endpoints
    const WSDL = [
        'certification' => [
            'auth' => 'https://palena.sii.cl/DTEWS/CrSeed.jws?WSDL',
            'token' => 'https://palena.sii.cl/DTEWS/GetTokenFromSeed.jws?WSDL',
            'dte' => 'https://palena.sii.cl/cgi_dte/UPL/DTEUpload',
            'boleta' => 'https://palena.sii.cl/cgi_dte/UPL/DTEUpload',
            'query_dte' => 'https://palena.sii.cl/DTEWS/QueryEstDte.jws?WSDL',
            'query_up' => 'https://palena.sii.cl/DTEWS/QueryEstUp.jws?WSDL',
        ],
        'production' => [
            'auth' => 'https://palena.sii.cl/DTEWS/CrSeed.jws?WSDL',
            'token' => 'https://palena.sii.cl/DTEWS/GetTokenFromSeed.jws?WSDL',
            'dte' => 'https://palena.sii.cl/cgi_dte/UPL/DTEUpload',
            'boleta' => 'https://palena.sii.cl/cgi_dte/UPL/DTEUpload',
            'query_dte' => 'https://palena.sii.cl/DTEWS/QueryEstDte.jws?WSDL',
            'query_up' => 'https://palena.sii.cl/DTEWS/QueryEstUp.jws?WSDL',
        ],
    ];

    // IVA rate
    const IVA = 19;

    private static string $environment = self::CERTIFICATION;

    public static function set(string $env): void
    {
        self::$environment = $env;
    }

    public static function get(): string
    {
        return self::$environment;
    }

    public static function isCertification(): bool
    {
        return self::$environment === self::CERTIFICATION;
    }

    public static function getUrl(string $service): string
    {
        return self::WSDL[self::$environment][$service] ?? '';
    }

    public static function getIVA(): int
    {
        return self::IVA;
    }
}
