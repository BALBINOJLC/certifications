<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Certification extends Model
{
    use HasFactory;

    const TYPE_BASIC = 'BASIC';
    const TYPE_BASIC_EXC = 'BASIC_EXC';
    const TYPE_FDC = 'FDC';
    const TYPE_EXC = 'EXC';
    const TYPE_GD = 'GD';
    const TYPE_BE = 'BE';
    const TYPE_BE_EXC = 'BE_EXC';

    const STATUS_PENDING = 'PENDING';
    const STATUS_RUNNING = 'RUNNING';
    const STATUS_COMPLETED = 'COMPLETED';
    const STATUS_FAILED = 'FAILED';
    const STATUS_CANCELLED = 'CANCELLED';

    const TYPES = [
        self::TYPE_BASIC => 'Facturación Básica (33, 56, 61)',
        self::TYPE_BASIC_EXC => 'Facturación Exenta Básica (34, 56, 61)',
        self::TYPE_FDC => 'Factura de Compra (46, 56, 61)',
        self::TYPE_EXC => 'Factura Exenta (34, 56, 61)',
        self::TYPE_GD => 'Guía de Despacho (52)',
        self::TYPE_BE => 'Boleta Electrónica (39)',
        self::TYPE_BE_EXC => 'Boleta Electrónica Exenta (41)',
    ];

    const TYPE_DTE_MAP = [
        self::TYPE_BASIC => [33, 56, 61],
        self::TYPE_BASIC_EXC => [34, 56, 61],
        self::TYPE_FDC => [46, 56, 61],
        self::TYPE_EXC => [34, 56, 61],
        self::TYPE_GD => [52],
        self::TYPE_BE => [39],
        self::TYPE_BE_EXC => [41],
    ];

    protected $fillable = [
        'company_id',
        'certificate_id',
        'type',
        'status',
        'step',
        'total_steps',
        'error_data',
        'error_count',
        'is_running',
        'folios_data',
        'result_data',
        'started_at',
        'completed_at',
    ];

    protected function casts(): array
    {
        return [
            'is_running' => 'boolean',
            'folios_data' => 'array',
            'result_data' => 'array',
            'started_at' => 'datetime',
            'completed_at' => 'datetime',
        ];
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function certificate(): BelongsTo
    {
        return $this->belongsTo(Certificate::class);
    }

    public function logs(): HasMany
    {
        return $this->hasMany(CertificationLog::class)->orderBy('created_at', 'asc');
    }

    public function getTypeLabel(): string
    {
        return self::TYPES[$this->type] ?? $this->type;
    }

    public function getDteTypes(): array
    {
        return self::TYPE_DTE_MAP[$this->type] ?? [];
    }

    public function isPending(): bool
    {
        return $this->status === self::STATUS_PENDING;
    }

    public function isRunning(): bool
    {
        return $this->status === self::STATUS_RUNNING || $this->is_running;
    }

    public function isCompleted(): bool
    {
        return $this->status === self::STATUS_COMPLETED;
    }

    public function isFailed(): bool
    {
        return $this->status === self::STATUS_FAILED;
    }

    public function getProgressPercentage(): int
    {
        if ($this->total_steps === 0) return 0;
        return (int) round(($this->step / $this->total_steps) * 100);
    }
}
