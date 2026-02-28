<script setup>
import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout.vue';
import { Head, Link, router } from '@inertiajs/vue3';
import { ref, watch } from 'vue';

const props = defineProps({
    certifications: Object,
    filters: Object,
    types: Object,
});

const search = ref(props.filters?.search || '');
const status = ref(props.filters?.status || '');
const type = ref(props.filters?.type || '');

const applyFilters = () => {
    router.get(route('certifications.index'), {
        search: search.value || undefined,
        status: status.value || undefined,
        type: type.value || undefined,
    }, { preserveState: true, replace: true });
};

let searchTimeout;
watch(search, () => {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(applyFilters, 300);
});

watch([status, type], applyFilters);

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
    <Head title="Certificaciones" />

    <AuthenticatedLayout>
        <template #header>
            <div class="flex items-center justify-between">
                <h2 class="text-xl font-semibold leading-tight text-gray-800">Certificaciones</h2>
                <Link :href="route('certifications.create')" class="inline-flex items-center rounded-md bg-indigo-600 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500">
                    Nueva Certificacion
                </Link>
            </div>
        </template>

        <div class="py-12">
            <div class="mx-auto max-w-7xl sm:px-6 lg:px-8">
                <div class="overflow-hidden bg-white shadow-sm sm:rounded-lg">
                    <!-- Filters -->
                    <div class="flex flex-wrap gap-4 border-b border-gray-200 p-4">
                        <input
                            v-model="search"
                            type="text"
                            placeholder="Buscar empresa..."
                            class="rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500 sm:text-sm"
                        />
                        <select
                            v-model="status"
                            class="rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500 sm:text-sm"
                        >
                            <option value="">Todos los estados</option>
                            <option value="pending">Pendiente</option>
                            <option value="running">En proceso</option>
                            <option value="completed">Completada</option>
                            <option value="failed">Fallida</option>
                        </select>
                        <select
                            v-model="type"
                            class="rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500 sm:text-sm"
                        >
                            <option value="">Todos los tipos</option>
                            <option v-for="(label, key) in types" :key="key" :value="key">{{ label }}</option>
                        </select>
                    </div>

                    <!-- Table -->
                    <div class="overflow-x-auto">
                        <table class="min-w-full divide-y divide-gray-200" v-if="certifications.data.length">
                            <thead class="bg-gray-50">
                                <tr>
                                    <th class="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Empresa</th>
                                    <th class="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Tipo</th>
                                    <th class="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Estado</th>
                                    <th class="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Progreso</th>
                                    <th class="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Creada</th>
                                    <th class="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">Actualizada</th>
                                    <th class="px-6 py-3"></th>
                                </tr>
                            </thead>
                            <tbody class="divide-y divide-gray-200 bg-white">
                                <tr v-for="cert in certifications.data" :key="cert.id">
                                    <td class="whitespace-nowrap px-6 py-4">
                                        <div class="text-sm font-medium text-gray-900">{{ cert.company }}</div>
                                        <div class="text-sm text-gray-500">{{ cert.company_rut }}</div>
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
                                                    <div class="h-2 rounded-full" :class="cert.status === 'failed' ? 'bg-red-500' : 'bg-indigo-600'" :style="{ width: cert.progress + '%' }"></div>
                                                </div>
                                            </div>
                                            <span class="text-xs text-gray-500">{{ cert.step }}/{{ cert.total_steps }}</span>
                                        </div>
                                    </td>
                                    <td class="whitespace-nowrap px-6 py-4 text-sm text-gray-500">{{ cert.created_at }}</td>
                                    <td class="whitespace-nowrap px-6 py-4 text-sm text-gray-500">{{ cert.updated_at }}</td>
                                    <td class="whitespace-nowrap px-6 py-4 text-right text-sm font-medium">
                                        <Link :href="route('certifications.show', cert.id)" class="text-indigo-600 hover:text-indigo-900">Ver</Link>
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                        <div v-else class="px-6 py-12 text-center text-gray-500">
                            No se encontraron certificaciones.
                        </div>
                    </div>

                    <!-- Pagination -->
                    <div v-if="certifications.links && certifications.links.length > 3" class="border-t border-gray-200 px-4 py-3">
                        <nav class="flex items-center justify-between">
                            <p class="text-sm text-gray-700">
                                Mostrando {{ certifications.from }} a {{ certifications.to }} de {{ certifications.total }}
                            </p>
                            <div class="flex space-x-1">
                                <template v-for="link in certifications.links" :key="link.label">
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
