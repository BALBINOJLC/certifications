<?php

namespace Database\Seeders;

use App\Models\Company;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        // Admin user
        User::create([
            'name' => 'Admin',
            'email' => 'admin@wasabil.com',
            'password' => Hash::make('password'),
        ]);

        // Sample companies
        Company::create([
            'rut' => '76000000-0',
            'razon_social' => 'Empresa Demo SpA',
            'giro' => 'Servicios de Tecnología',
            'direccion' => 'Av. Providencia 1234',
            'comuna' => 'Providencia',
            'ciudad' => 'Santiago',
            'telefono' => '+56912345678',
            'email' => 'contacto@demo.cl',
            'codigo_actividad' => '620100',
            'resolution_date' => '2024-01-15',
            'resolution_number' => 80,
            'environment' => 'certification',
            'status' => 'active',
        ]);

        Company::create([
            'rut' => '76111111-1',
            'razon_social' => 'Comercial Test Ltda',
            'giro' => 'Venta al por menor',
            'direccion' => 'Calle Ejemplo 567',
            'comuna' => 'Las Condes',
            'ciudad' => 'Santiago',
            'email' => 'info@test.cl',
            'codigo_actividad' => '471100',
            'environment' => 'certification',
            'status' => 'active',
        ]);
    }
}
