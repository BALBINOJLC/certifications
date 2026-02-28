<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Folio extends Model
{
    use HasFactory;

    const DTE_LABELS = [
        33 => 'Factura Electrónica',
        34 => 'Factura Exenta Electrónica',
        39 => 'Boleta Electrónica',
        41 => 'Boleta Exenta Electrónica',
        46 => 'Factura de Compra Electrónica',
        52 => 'Guía de Despacho Electrónica',
        56 => 'Nota de Débito Electrónica',
        61 => 'Nota de Crédito Electrónica',
    ];

    protected $fillable = [
        'company_id',
        'dte_type',
        'from_number',
        'to_number',
        'caf_xml',
        'environment',
        'status',
    ];

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function getDteLabel(): string
    {
        return self::DTE_LABELS[$this->dte_type] ?? "Tipo {$this->dte_type}";
    }

    public function getQuantity(): int
    {
        return $this->to_number - $this->from_number + 1;
    }

    public function isActive(): bool
    {
        return $this->status === 'active';
    }
}
