<script setup>
import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout.vue';
import { Head, Link } from '@inertiajs/vue3';

const props = defineProps({
    stats: Object,
    recentCertifications: Array,
});

const statusColors = {
    pending: 'bg-yellow-100 text-yellow-800',
    running: 'bg-blue-100 text-blue-800',
    completed: 'bg-green-100 text-green-800',
    failed: 'bg-red-100 text-red-800',
    cancelled: 'bg-gray-100 text-gray-800',
};

const statusLabels = {
    pending: 'Pendiente',
    running: 'En proceso',
    completed: 'Completada',
    failed: 'Fallida',
    cancelled: 'Cancelada',
};
</script>

<template>
    <Head title="Dashboard" />

    <AuthenticatedLayout>
        <template #header>
            <h2 class="text-xl font-semibold leading-tight text-gray-800">
                Dashboard
            </h2>
        </template>

        <div class="py-12">
            <div class="mx-auto max-w-7xl sm:px-6 lg:px-8">
                <!-- Stats Grid -->
                <div class="mb-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                    <div class="overflow-hidden rounded-lg bg-white px-4 py-5 shadow sm:p-6">
                        <dt class="truncate text-sm font-medium text-gray-500">Empresas Activas</dt>
                        <dd class="mt-1 text-3xl font-semibold tracking-tight text-gray-900">
                            {{ stats.active_companies }}
                        </dd>
                        <p class="mt-1 text-sm text-gray-500">de {{ stats.total_companies }} total</p>
                    </div>

                    <div class="overflow-hidden rounded-lg bg-white px-4 py-5 shadow sm:p-6">
                        <dt class="truncate text-sm font-medium text-gray-500">Certificaciones en Proceso</dt>
                        <dd class="mt-1 text-3xl font-semibold tracking-tight text-blue-600">
                            {{ stats.certifications_running }}
                        </dd>
                        <p class="mt-1 text-sm text-gray-500">{{ stats.certifications_pending }} pendientes</p>
                    </div>

                    <div class="overflow-hidden rounded-lg bg-white px-4 py-5 shadow sm:p-6">
                        <dt class="truncate text-sm font-medium text-gray-500">Certificaciones Completadas</dt>
                        <dd class="mt-1 text-3xl font-semibold tracking-tight text-green-600">
                            {{ stats.certifications_completed }}
                        </dd>
                        <p class="mt-1 text-sm text-gray-500">{{ stats.certifications_failed }} fallidas</p>
                    </div>

                    <div class="overflow-hidden rounded-lg bg-white px-4 py-5 shadow sm:p-6">
                        <dt class="truncate text-sm font-medium text-gray-500">Certificados por Vencer</dt>
                        <dd class="mt-1 text-3xl font-semibold tracking-tight" :class="stats.expiring_certificates > 0 ? 'text-red-600' : 'text-gray-900'">
                            {{ stats.expiring_certificates }}
                        </dd>
                        <p class="mt-1 text-sm text-gray-500">en los proximos 30 dias</p>
                    </div>
                </div>

                <!-- Recent Certifications -->
                <div class="overflow-hidden bg-white shadow-sm sm:rounded-lg">
                    <div class="border-b border-gray-200 px-4 py-5 sm:px-6">
                        <div class="flex items-center justify-between">
                            <h3 class="text-lg font-medium leading-6 text-gray-900">Certificaciones Recientes</h3>
                            <Link :href="route('certifications.create')" class="inline-flex items-center rounded-md bg-indigo-600 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500">
                                Nueva Certificacion
                            </Link>
                        </div>
                    </div>
                    <div class="overflow-x-auto">
                        <table class="min-w-full divide-y divide-gray-200" v-if="recentCertifications.length">
                            <thead class="bg-gray-50">
                                <tr>
                                    <th class="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Empresa</th>
                                    <th class="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Tipo</th>
                                    <th class="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Estado</th>
                                    <th class="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Progreso</th>
                                    <th class="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Actualizado</th>
                                    <th class="px-6 py-3"></th>
                                </tr>
                            </thead>
                            <tbody class="divide-y divide-gray-200 bg-white">
                                <tr v-for="cert in recentCertifications" :key="cert.id">
                                    <td class="whitespace-nowrap px-6 py-4">
                                        <div class="text-sm font-medium text-gray-900">{{ cert.company }}</div>
                                        <div class="text-sm text-gray-500">{{ cert.rut }}</div>
                                    </td>
                                    <td class="whitespace-nowrap px-6 py-4 text-sm text-gray-900">{{ cert.type_label }}</td>
                                    <td class="whitespace-nowrap px-6 py-4">
                                        <span class="inline-flex rounded-full px-2 text-xs font-semibold leading-5" :class="statusColors[cert.status]">
                                            {{ statusLabels[cert.status] || cert.status }}
                                        </span>
                                    </td>
                                    <td class="whitespace-nowrap px-6 py-4">
                                        <div class="flex items-center">
                                            <div class="mr-2 w-16">
                                                <div class="h-2 w-full rounded-full bg-gray-200">
                                                    <div class="h-2 rounded-full bg-indigo-600" :style="{ width: cert.progress + '%' }"></div>
                                                </div>
                                            </div>
                                            <span class="text-sm text-gray-500">{{ cert.progress }}%</span>
                                        </div>
                                    </td>
                                    <td class="whitespace-nowrap px-6 py-4 text-sm text-gray-500">{{ cert.updated_at }}</td>
                                    <td class="whitespace-nowrap px-6 py-4 text-right text-sm font-medium">
                                        <Link :href="route('certifications.show', cert.id)" class="text-indigo-600 hover:text-indigo-900">Ver</Link>
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                        <div v-else class="px-6 py-12 text-center text-gray-500">
                            No hay certificaciones registradas.
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </AuthenticatedLayout>
</template>
