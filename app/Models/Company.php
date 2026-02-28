<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class Company extends Model
{
    use HasFactory;

    protected $fillable = [
        'rut',
        'razon_social',
        'giro',
        'direccion',
        'comuna',
        'ciudad',
        'telefono',
        'email',
        'codigo_actividad',
        'resolution_date',
        'resolution_number',
        'environment',
        'status',
    ];

    protected function casts(): array
    {
        return [
            'resolution_date' => 'date',
        ];
    }

    public function certificates(): HasMany
    {
        return $this->hasMany(Certificate::class);
    }

    public function activeCertificate(): HasOne
    {
        return $this->hasOne(Certificate::class)->where('is_active', true)->latest();
    }

    public function certifications(): HasMany
    {
        return $this->hasMany(Certification::class);
    }

    public function folios(): HasMany
    {
        return $this->hasMany(Folio::class);
    }

    public function isActive(): bool
    {
        return $this->status === 'active';
    }
}
