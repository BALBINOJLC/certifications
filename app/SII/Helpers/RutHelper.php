<?php

namespace App\SII\Helpers;

class RutHelper
{
    public static function validate(string $rut): bool
    {
        $rut = self::clean($rut);
        if (strlen($rut) < 2) return false;

        $dv = strtoupper(substr($rut, -1));
        $number = substr($rut, 0, -1);

        return self::calculateDv($number) === $dv;
    }

    public static function calculateDv(string $number): string
    {
        $number = preg_replace('/[^0-9]/', '', $number);
        $sum = 0;
        $factor = 2;

        for ($i = strlen($number) - 1; $i >= 0; $i--) {
            $sum += intval($number[$i]) * $factor;
            $factor = $factor === 7 ? 2 : $factor + 1;
        }

        $dv = 11 - ($sum % 11);

        return match ($dv) {
            11 => '0',
            10 => 'K',
            default => (string)$dv,
        };
    }

    public static function format(string $rut): string
    {
        $rut = self::clean($rut);
        if (strlen($rut) < 2) return $rut;

        $dv = substr($rut, -1);
        $number = substr($rut, 0, -1);
        $formatted = number_format((int)$number, 0, '', '.');

        return "{$formatted}-{$dv}";
    }

    public static function clean(string $rut): string
    {
        return preg_replace('/[^0-9kK]/', '', $rut);
    }

    public static function split(string $rut): array
    {
        $rut = self::clean($rut);
        $dv = strtoupper(substr($rut, -1));
        $number = substr($rut, 0, -1);

        return [$number, $dv];
    }

    public static function join(string $number, string $dv): string
    {
        return "{$number}-{$dv}";
    }
}
