<script setup>
import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout.vue';
import { Head, Link, router } from '@inertiajs/vue3';
import { ref, watch } from 'vue';

const props = defineProps({
    companies: Object,
    filters: Object,
});

const search = ref(props.filters?.search || '');

let searchTimeout;
watch(search, (value) => {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => {
        router.get(route('companies.index'), { search: value || undefined }, { preserveState: true, replace: true });
    }, 300);
});

const statusLabels = {
    active: 'Activa',
    inactive: 'Inactiva',
};
</script>

<template>
    <Head title="Empresas" />

    <AuthenticatedLayout>
        <template #header>
            <div class="flex items-center justify-between">
                <h2 class="text-xl font-semibold leading-tight text-gray-800">Empresas</h2>
                <Link :href="route('companies.create')" class="inline-flex items-center rounded-md bg-indigo-600 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500">
                    Nueva Empresa
                </Link>
            </div>
        </template>

        <div class="py-12">
            <div class="mx-auto max-w-7xl sm:px-6 lg:px-8">
                <div class="overflow-hidden bg-white shadow-sm sm:rounded-lg">
                    <!-- Search -->
                    <div class="border-b border-gray-200 p-4">
                        <input
                            v-model="search"
                            type="text"
                            placeholder="Buscar por razon social o RUT..."
                            class="w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500 sm:max-w-md sm:text-sm"
                        />
                    </div>

                    <!-- Table -->
                    <div class="overflow-x-auto">
                        <table class="min-w-full divide-y divide-gray-200" v-if="companies.data.length">
                            <thead class="bg-gray-50">
                                <tr>
                                    <th class="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">RUT</th>
                                    <th class="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Razon Social</th>
                                    <th class="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Giro</th>
                                    <th class="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Estado</th>
                                    <th class="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Certificado PFX</th>
                                    <th class="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Certificaciones</th>
                                    <th class="px-6 py-3"></th>
                                </tr>
                            </thead>
                            <tbody class="divide-y divide-gray-200 bg-white">
                                <tr v-for="company in companies.data" :key="company.id">
                                    <td class="whitespace-nowrap px-6 py-4 text-sm font-medium text-gray-900">{{ company.rut }}</td>
                                    <td class="whitespace-nowrap px-6 py-4 text-sm text-gray-900">{{ company.razon_social }}</td>
                                    <td class="px-6 py-4 text-sm text-gray-500">{{ company.giro || '-' }}</td>
                                    <td class="whitespace-nowrap px-6 py-4">
                                        <span class="inline-flex rounded-full px-2 text-xs font-semibold leading-5"
                                            :class="company.status === 'active' ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-800'">
                                            {{ statusLabels[company.status] || company.status }}
                                        </span>
                                    </td>
                                    <td class="whitespace-nowrap px-6 py-4 text-sm">
                                        <template v-if="company.certificate_expires">
                                            <span :class="company.certificate_days_left <= 30 ? 'text-red-600 font-semibold' : 'text-gray-500'">
                                                {{ company.certificate_expires }}
                                            </span>
                                            <span v-if="company.certificate_days_left <= 30" class="text-xs text-red-500">
                                                ({{ company.certificate_days_left }}d)
                                            </span>
                                        </template>
                                        <span v-else class="text-gray-400">Sin certificado</span>
                                    </td>
                                    <td class="whitespace-nowrap px-6 py-4 text-sm text-gray-500">{{ company.certifications_count }}</td>
                                    <td class="whitespace-nowrap px-6 py-4 text-right text-sm font-medium">
                                        <Link :href="route('companies.show', company.id)" class="text-indigo-600 hover:text-indigo-900">Ver</Link>
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                        <div v-else class="px-6 py-12 text-center text-gray-500">
                            No se encontraron empresas.
                        </div>
                    </div>

                    <!-- Pagination -->
                    <div v-if="companies.links && companies.links.length > 3" class="border-t border-gray-200 px-4 py-3">
                        <nav class="flex items-center justify-between">
                            <p class="text-sm text-gray-700">
                                Mostrando {{ companies.from }} a {{ companies.to }} de {{ companies.total }}
                            </p>
                            <div class="flex space-x-1">
                                <template v-for="link in companies.links" :key="link.label">
                                    <Link
                                        v-if="link.url"
                                        :href="link.url"
                                        class="rounded-md px-3 py-1 text-sm"
                                        :class="link.active ? 'bg-indigo-600 text-white' : 'text-gray-700 hover:bg-gray-100'"
                                        v-html="link.label"
                                        preserve-state
                                    />
                                    <span v-else class="rounded-md px-3 py-1 text-sm text-gray-400" v-html="link.label" />
                                </template>
                            </div>
                        </nav>
                    </div>
                </div>
            </div>
        </div>
    </AuthenticatedLayout>
</template>
