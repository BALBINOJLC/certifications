<?php

namespace App\SII\Helpers;

use App\SII\SiiEnvironment;

class MontoHelper
{
    public static function calculateNeto(int $monto): int
    {
        return $monto;
    }

    public static function calculateIva(int $neto): int
    {
        return (int)round($neto * SiiEnvironment::getIVA() / 100);
    }

    public static function calculateTotal(int $neto): int
    {
        return $neto + self::calculateIva($neto);
    }

    public static function calculateNetoFromTotal(int $total): int
    {
        return (int)round($total / (1 + SiiEnvironment::getIVA() / 100));
    }

    public static function calculateMontoItem(float $qty, float $price): int
    {
        return (int)round($qty * $price);
    }
}
