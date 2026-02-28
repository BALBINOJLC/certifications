<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('folios', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained()->cascadeOnDelete();
            $table->integer('dte_type');
            $table->integer('from_number');
            $table->integer('to_number');
            $table->longText('caf_xml')->nullable();
            $table->enum('environment', ['certification', 'production'])->default('certification');
            $table->enum('status', ['active', 'used', 'annulled'])->default('active');
            $table->timestamps();

            $table->index(['company_id', 'dte_type']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('folios');
    }
};
