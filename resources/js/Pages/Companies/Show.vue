<script setup>
import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout.vue';
import { Head, Link, router } from '@inertiajs/vue3';

const props = defineProps({
    company: Object,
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

const deleteCompany = () => {
    if (confirm('¿Seguro que desea eliminar esta empresa?')) {
        router.delete(route('companies.destroy', props.company.id));
    }
};
</script>

<template>
    <Head :title="company.razon_social" />

    <AuthenticatedLayout>
        <template #header>
            <div class="flex items-center justify-between">
                <div>
                    <h2 class="text-xl font-semibold leading-tight text-gray-800">{{ company.razon_social }}</h2>
                    <p class="mt-1 text-sm text-gray-500">{{ company.rut }}</p>
                </div>
                <div class="flex space-x-3">
                    <Link :href="route('certificates.upload', company.id)" class="inline-flex items-center rounded-md bg-green-600 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-green-500">
                        Subir PFX
                    </Link>
                    <Link :href="route('companies.edit', company.id)" class="inline-flex items-center rounded-md bg-indigo-600 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500">
                        Editar
                    </Link>
                    <button @click="deleteCompany" class="inline-flex items-center rounded-md bg-red-600 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-red-500">
                        Eliminar
                    </button>
                </div>
            </div>
        </template>

        <div class="py-12">
            <div class="mx-auto max-w-7xl sm:px-6 lg:px-8">
                <div class="grid grid-cols-1 gap-6 lg:grid-cols-3">
                    <!-- Company Info -->
                    <div class="overflow-hidden bg-white shadow-sm sm:rounded-lg">
                        <div class="border-b border-gray-200 px-4 py-5 sm:px-6">
                            <h3 class="text-lg font-medium leading-6 text-gray-900">Informacion</h3>
                        </div>
                        <dl class="divide-y divide-gray-200">
                            <div class="px-4 py-3 sm:grid sm:grid-cols-3 sm:gap-4 sm:px-6">
                                <dt class="text-sm font-medium text-gray-500">Giro</dt>
                                <dd class="mt-1 text-sm text-gray-900 sm:col-span-2 sm:mt-0">{{ company.giro || '-' }}</dd>
                            </div>
                            <div class="px-4 py-3 sm:grid sm:grid-cols-3 sm:gap-4 sm:px-6">
                                <dt class="text-sm font-medium text-gray-500">Direccion</dt>
                                <dd class="mt-1 text-sm text-gray-900 sm:col-span-2 sm:mt-0">{{ company.direccion || '-' }}</dd>
                            </div>
                            <div class="px-4 py-3 sm:grid sm:grid-cols-3 sm:gap-4 sm:px-6">
                                <dt class="text-sm font-medium text-gray-500">Comuna</dt>
                                <dd class="mt-1 text-sm text-gray-900 sm:col-span-2 sm:mt-0">{{ company.comuna || '-' }}</dd>
                            </div>
                            <div class="px-4 py-3 sm:grid sm:grid-cols-3 sm:gap-4 sm:px-6">
                                <dt class="text-sm font-medium text-gray-500">Ciudad</dt>
                                <dd class="mt-1 text-sm text-gray-900 sm:col-span-2 sm:mt-0">{{ company.ciudad || '-' }}</dd>
                            </div>
                            <div class="px-4 py-3 sm:grid sm:grid-cols-3 sm:gap-4 sm:px-6">
                                <dt class="text-sm font-medium text-gray-500">Telefono</dt>
                                <dd class="mt-1 text-sm text-gray-900 sm:col-span-2 sm:mt-0">{{ company.telefono || '-' }}</dd>
                            </div>
                            <div class="px-4 py-3 sm:grid sm:grid-cols-3 sm:gap-4 sm:px-6">
                                <dt class="text-sm font-medium text-gray-500">Email</dt>
                                <dd class="mt-1 text-sm text-gray-900 sm:col-span-2 sm:mt-0">{{ company.email || '-' }}</dd>
                            </div>
                            <div class="px-4 py-3 sm:grid sm:grid-cols-3 sm:gap-4 sm:px-6">
                                <dt class="text-sm font-medium text-gray-500">Ambiente</dt>
                                <dd class="mt-1 text-sm text-gray-900 sm:col-span-2 sm:mt-0">
                                    <span class="inline-flex rounded-full px-2 text-xs font-semibold leading-5"
                                        :class="company.environment === 'certification' ? 'bg-yellow-100 text-yellow-800' : 'bg-green-100 text-green-800'">
                                        {{ company.environment === 'certification' ? 'Certificacion' : 'Produccion' }}
                                    </span>
                                </dd>
                            </div>
                            <div class="px-4 py-3 sm:grid sm:grid-cols-3 sm:gap-4 sm:px-6">
                                <dt class="text-sm font-medium text-gray-500">Resolucion</dt>
                                <dd class="mt-1 text-sm text-gray-900 sm:col-span-2 sm:mt-0">
                                    <template v-if="company.resolution_number">
                                        N° {{ company.resolution_number }} del {{ company.resolution_date }}
                                    </template>
                                    <span v-else class="text-gray-400">-</span>
                                </dd>
                            </div>
                        </dl>
                    </div>

                    <!-- Certificate Info -->
                    <div class="overflow-hidden bg-white shadow-sm sm:rounded-lg">
                        <div class="border-b border-gray-200 px-4 py-5 sm:px-6">
                            <h3 class="text-lg font-medium leading-6 text-gray-900">Certificado PFX</h3>
                        </div>
                        <div v-if="company.certificate" class="p-4">
                            <dl class="space-y-3">
                                <div>
                                    <dt class="text-sm font-medium text-gray-500">Titular</dt>
                                    <dd class="mt-1 text-sm text-gray-900">{{ company.certificate.owner_name }}</dd>
                                </div>
                                <div>
                                    <dt class="text-sm font-medium text-gray-500">RUT Titular</dt>
                                    <dd class="mt-1 text-sm text-gray-900">{{ company.certificate.owner_rut }}</dd>
                                </div>
                                <div>
                                    <dt class="text-sm font-medium text-gray-500">Vencimiento</dt>
                                    <dd class="mt-1 text-sm" :class="company.certificate.is_expired ? 'font-semibold text-red-600' : company.certificate.days_left <= 30 ? 'font-semibold text-yellow-600' : 'text-gray-900'">
                                        {{ company.certificate.expires_at }}
                                        <span class="text-xs">({{ company.certificate.days_left }} dias)</span>
                                    </dd>
                                </div>
                            </dl>
                            <div v-if="company.certificate.is_expired" class="mt-4 rounded-md bg-red-50 p-3">
                                <p class="text-sm text-red-700">El certificado esta expirado. Suba uno nuevo para continuar.</p>
                            </div>
                        </div>
                        <div v-else class="p-6 text-center text-gray-500">
                            <p class="mb-3">No hay certificado PFX activo.</p>
                            <Link :href="route('certificates.upload', company.id)" class="text-sm text-indigo-600 hover:text-indigo-900">
                                Subir certificado
                            </Link>
                        </div>
                    </div>

                    <!-- Certifications -->
                    <div class="overflow-hidden bg-white shadow-sm sm:rounded-lg">
                        <div class="border-b border-gray-200 px-4 py-5 sm:px-6">
                            <h3 class="text-lg font-medium leading-6 text-gray-900">Certificaciones</h3>
                        </div>
                        <div v-if="company.certifications.length" class="divide-y divide-gray-200">
                            <Link
                                v-for="cert in company.certifications"
                                :key="cert.id"
                                :href="route('certifications.show', cert.id)"
                                class="block px-4 py-3 hover:bg-gray-50"
                            >
                                <div class="flex items-center justify-between">
                                    <div>
                                        <p class="text-sm font-medium text-gray-900">{{ cert.type_label }}</p>
                                        <p class="text-xs text-gray-500">{{ cert.created_at }}</p>
                                    </div>
                                    <div class="flex items-center space-x-2">
                                        <div class="h-2 w-12 rounded-full bg-gray-200">
                                            <div class="h-2 rounded-full bg-indigo-600" :style="{ width: cert.progress + '%' }"></div>
                                        </div>
                                        <span class="inline-flex rounded-full px-2 text-xs font-semibold leading-5" :class="statusColors[cert.status]">
                                            {{ statusLabels[cert.status] || cert.status }}
                                        </span>
                                    </div>
                                </div>
                            </Link>
                        </div>
                        <div v-else class="p-6 text-center text-gray-500">
                            No hay certificaciones registradas.
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </AuthenticatedLayout>
</template>
