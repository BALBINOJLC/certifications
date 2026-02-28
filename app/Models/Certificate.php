<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Certificate extends Model
{
    use HasFactory;

    protected $fillable = [
        'company_id',
        'pfx_path',
        'pfx_password',
        'owner_rut',
        'owner_name',
        'issued_at',
        'expires_at',
        'is_active',
    ];

    protected function casts(): array
    {
        return [
            'pfx_password' => 'encrypted',
            'issued_at' => 'datetime',
            'expires_at' => 'datetime',
            'is_active' => 'boolean',
        ];
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function certifications(): HasMany
    {
        return $this->hasMany(Certification::class);
    }

    public function isExpired(): bool
    {
        return $this->expires_at->isPast();
    }

    public function daysUntilExpiration(): int
    {
        return (int) now()->diffInDays($this->expires_at, false);
    }
}
