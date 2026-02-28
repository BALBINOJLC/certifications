<script setup>
import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout.vue';
import { Head, Link, router } from '@inertiajs/vue3';
import { ref, watch } from 'vue';

const props = defineProps({
    folios: Object,
    companies: Array,
    dteLabels: Object,
    filters: Object,
});

const companyId = ref(props.filters?.company_id || '');
const dteType = ref(props.filters?.dte_type || '');

const applyFilters = () => {
    router.get(route('folios.index'), {
        company_id: companyId.value || undefined,
        dte_type: dteType.value || undefined,
    }, { preserveState: true, replace: true });
};

watch([companyId, dteType], applyFilters);

const statusColors = {
    active: 'bg-green-100 text-green-800',
    used: 'bg-gray-100 text-gray-800',
    annulled: 'bg-red-100 text-red-800',
};

const statusLabels = {
    active: 'Activo',
    used: 'Usado',
    annulled: 'Anulado',
};
</script>

<template>
    <Head title="Folios" />

    <AuthenticatedLayout>
        <template #header>
            <h2 class="text-xl font-semibold leading-tight text-gray-800">Folios</h2>
        </template>

        <div class="py-12">
            <div class="mx-auto max-w-7xl sm:px-6 lg:px-8">
                <div class="overflow-hidden bg-white shadow-sm sm:rounded-lg">
                    <!-- Filters -->
                    <div class="flex flex-wrap gap-4 border-b border-gray-200 p-4">
                        <select
                            v-model="companyId"
                            class="rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500 sm:text-sm"
                        >
                            <option value="">Todas las empresas</option>
                            <option v-for="company in companies" :key="company.id" :value="company.id">
                                {{ company.razon_social }}
                            </option>
                        </select>
                        <select
                            v-model="dteType"
                            class="rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500 sm:text-sm"
                        >
                            <option value="">Todos los tipos DTE</option>
                            <option v-for="(label, code) in dteLabels" :key="code" :value="code">
                                {{ code }} - {{ label }}
                            </option>
                        </select>
                    </div>

                    <!-- Table -->
                    <div class="overflow-x-auto">
                        <table class="min-w-full divide-y divide-gray-200" v-if="folios.data.length">
                            <thead class="bg-gray-50">
                                <tr>
                                    <th class="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Empresa</th>
                                    <th class="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Tipo DTE</th>
                                    <th class="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Rango</th>
                                    <th class="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Cantidad</th>
                                    <th class="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Ambiente</th>
                                    <th class="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Estado</th>
                                    <th class="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Creado</th>
                                </tr>
                            </thead>
                            <tbody class="divide-y divide-gray-200 bg-white">
                                <tr v-for="folio in folios.data" :key="folio.id">
                                    <td class="whitespace-nowrap px-6 py-4">
                                        <div class="text-sm font-medium text-gray-900">{{ folio.company }}</div>
                                        <div class="text-sm text-gray-500">{{ folio.company_rut }}</div>
                                    </td>
                                    <td class="whitespace-nowrap px-6 py-4">
                                        <div class="text-sm font-medium text-gray-900">{{ folio.dte_label }}</div>
                                        <div class="text-xs text-gray-500">Tipo {{ folio.dte_type }}</div>
                                    </td>
                                    <td class="whitespace-nowrap px-6 py-4 text-sm text-gray-900">
                                        {{ folio.from_number }} - {{ folio.to_number }}
                                    </td>
                                    <td class="whitespace-nowrap px-6 py-4 text-sm text-gray-500">{{ folio.quantity }}</td>
                                    <td class="whitespace-nowrap px-6 py-4">
                                        <span class="inline-flex rounded-full px-2 text-xs font-semibold leading-5"
                                            :class="folio.environment === 'certification' ? 'bg-yellow-100 text-yellow-800' : 'bg-green-100 text-green-800'">
                                            {{ folio.environment === 'certification' ? 'Certificacion' : 'Produccion' }}
                                        </span>
                                    </td>
                                    <td class="whitespace-nowrap px-6 py-4">
                                        <span class="inline-flex rounded-full px-2 text-xs font-semibold leading-5" :class="statusColors[folio.status]">
                                            {{ statusLabels[folio.status] || folio.status }}
                                        </span>
                                    </td>
                                    <td class="whitespace-nowrap px-6 py-4 text-sm text-gray-500">{{ folio.created_at }}</td>
                                </tr>
                            </tbody>
                        </table>
                        <div v-else class="px-6 py-12 text-center text-gray-500">
                            No se encontraron folios.
                        </div>
                    </div>

                    <!-- Pagination -->
                    <div v-if="folios.links && folios.links.length > 3" class="border-t border-gray-200 px-4 py-3">
                        <nav class="flex items-center justify-between">
                            <p class="text-sm text-gray-700">
                                Mostrando {{ folios.from }} a {{ folios.to }} de {{ folios.total }}
                            </p>
                            <div class="flex space-x-1">
                                <template v-for="link in folios.links" :key="link.label">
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
