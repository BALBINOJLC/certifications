<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('certifications', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained()->cascadeOnDelete();
            $table->foreignId('certificate_id')->constrained()->cascadeOnDelete();
            $table->enum('type', [
                'BASIC',
                'BASIC_EXC',
                'FDC',
                'EXC',
                'GD',
                'BE',
                'BE_EXC',
            ]);
            $table->string('status', 50)->default('PENDING');
            $table->integer('step')->default(0);
            $table->integer('total_steps')->default(0);
            $table->text('error_data')->nullable();
            $table->integer('error_count')->default(0);
            $table->boolean('is_running')->default(false);
            $table->json('folios_data')->nullable();
            $table->json('result_data')->nullable();
            $table->timestamp('started_at')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->timestamps();

            $table->index(['company_id', 'type']);
            $table->index('status');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('certifications');
    }
};
