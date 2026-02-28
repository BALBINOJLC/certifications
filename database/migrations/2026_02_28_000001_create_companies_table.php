<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('companies', function (Blueprint $table) {
            $table->id();
            $table->string('rut', 12)->unique();
            $table->string('razon_social');
            $table->string('giro')->nullable();
            $table->string('direccion')->nullable();
            $table->string('comuna', 100)->nullable();
            $table->string('ciudad', 100)->nullable();
            $table->string('telefono', 20)->nullable();
            $table->string('email')->nullable();
            $table->string('codigo_actividad')->nullable();
            $table->date('resolution_date')->nullable();
            $table->integer('resolution_number')->nullable();
            $table->enum('environment', ['certification', 'production'])->default('certification');
            $table->enum('status', ['active', 'inactive'])->default('active');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('companies');
    }
};
