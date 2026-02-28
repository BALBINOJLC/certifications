<script setup>
import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout.vue';
import { Head, Link, router } from '@inertiajs/vue3';

const props = defineProps({
    certification: Object,
    steps: Array,
    logs: Array,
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

const logStatusColors = {
    started: 'text-blue-600',
    processing: 'text-blue-600',
    step_completed: 'text-green-600',
    completed: 'text-green-600',
    failed: 'text-red-600',
    retrying: 'text-yellow-600',
};

const retry = () => {
    router.post(route('certifications.retry', props.certification.id));
};

const destroy = () => {
    if (confirm('¿Seguro que desea eliminar esta certificacion?')) {
        router.delete(route('certifications.destroy', props.certification.id));
    }
};

const getStepStatus = (stepIndex) => {
    if (stepIndex < props.certification.step) return 'completed';
    if (stepIndex === props.certification.step && props.certification.status === 'running') return 'running';
    if (stepIndex === props.certification.step && props.certification.status === 'failed') return 'failed';
    return 'pending';
};
</script>

<template>
    <Head :title="`Certificacion #${certification.id}`" />

    <AuthenticatedLayout>
        <template #header>
            <div class="flex items-center justify-between">
                <div>
                    <h2 class="text-xl font-semibold leading-tight text-gray-800">
                        Certificacion #{{ certification.id }}
                    </h2>
                    <p class="mt-1 text-sm text-gray-500">
                        {{ certification.company.razon_social }} ({{ certification.company.rut }})
                    </p>
                </div>
                <div class="flex space-x-3">
                    <button
                        v-if="certification.status === 'failed'"
                        @click="retry"
                        class="inline-flex items-center rounded-md bg-yellow-600 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-yellow-500"
                    >
                        Reintentar
                    </button>
                    <button
                        v-if="certification.status !== 'running'"
                        @click="destroy"
                        class="inline-flex items-center rounded-md bg-red-600 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-red-500"
                    >
                        Eliminar
                    </button>
                </div>
            </div>
        </template>

        <div class="py-12">
            <div class="mx-auto max-w-7xl sm:px-6 lg:px-8">
                <div class="grid grid-cols-1 gap-6 lg:grid-cols-3">
                    <!-- Info Card -->
                    <div class="overflow-hidden bg-white shadow-sm sm:rounded-lg">
                        <div class="border-b border-gray-200 px-4 py-5 sm:px-6">
                            <h3 class="text-lg font-medium leading-6 text-gray-900">Detalles</h3>
                        </div>
                        <dl class="divide-y divide-gray-200">
                            <div class="px-4 py-3 sm:grid sm:grid-cols-3 sm:gap-4 sm:px-6">
                                <dt class="text-sm font-medium text-gray-500">Tipo</dt>
                                <dd class="mt-1 text-sm text-gray-900 sm:col-span-2 sm:mt-0">{{ certification.type_label }}</dd>
                            </div>
                            <div class="px-4 py-3 sm:grid sm:grid-cols-3 sm:gap-4 sm:px-6">
                                <dt class="text-sm font-medium text-gray-500">Estado</dt>
                                <dd class="mt-1 sm:col-span-2 sm:mt-0">
                                    <span class="inline-flex rounded-full px-2 text-xs font-semibold leading-5" :class="statusColors[certification.status]">
                                        {{ statusLabels[certification.status] || certification.status }}
                                    </span>
                                </dd>
                            </div>
                            <div class="px-4 py-3 sm:grid sm:grid-cols-3 sm:gap-4 sm:px-6">
                                <dt class="text-sm font-medium text-gray-500">Progreso</dt>
                                <dd class="mt-1 sm:col-span-2 sm:mt-0">
                                    <div class="flex items-center">
                                        <div class="mr-2 flex-1">
                                            <div class="h-2 w-full rounded-full bg-gray-200">
                                                <div class="h-2 rounded-full" :class="certification.status === 'failed' ? 'bg-red-500' : 'bg-indigo-600'" :style="{ width: certification.progress + '%' }"></div>
                                            </div>
                                        </div>
                                        <span class="text-sm text-gray-500">{{ certification.progress }}%</span>
                                    </div>
                                    <p class="mt-1 text-xs text-gray-500">Paso {{ certification.step }} de {{ certification.total_steps }}</p>
                                </dd>
                            </div>
                            <div v-if="certification.error_count > 0" class="px-4 py-3 sm:grid sm:grid-cols-3 sm:gap-4 sm:px-6">
                                <dt class="text-sm font-medium text-gray-500">Errores</dt>
                                <dd class="mt-1 text-sm text-red-600 sm:col-span-2 sm:mt-0">{{ certification.error_count }}</dd>
                            </div>
                            <div class="px-4 py-3 sm:grid sm:grid-cols-3 sm:gap-4 sm:px-6">
                                <dt class="text-sm font-medium text-gray-500">Creada</dt>
                                <dd class="mt-1 text-sm text-gray-900 sm:col-span-2 sm:mt-0">{{ certification.created_at }}</dd>
                            </div>
                            <div v-if="certification.started_at" class="px-4 py-3 sm:grid sm:grid-cols-3 sm:gap-4 sm:px-6">
                                <dt class="text-sm font-medium text-gray-500">Iniciada</dt>
                                <dd class="mt-1 text-sm text-gray-900 sm:col-span-2 sm:mt-0">{{ certification.started_at }}</dd>
                            </div>
                            <div v-if="certification.completed_at" class="px-4 py-3 sm:grid sm:grid-cols-3 sm:gap-4 sm:px-6">
                                <dt class="text-sm font-medium text-gray-500">Completada</dt>
                                <dd class="mt-1 text-sm text-gray-900 sm:col-span-2 sm:mt-0">{{ certification.completed_at }}</dd>
                            </div>
                        </dl>

                        <!-- Error Detail -->
                        <div v-if="certification.error_data" class="border-t border-gray-200 p-4">
                            <h4 class="text-sm font-medium text-red-600">Ultimo Error</h4>
                            <pre class="mt-2 max-h-40 overflow-auto rounded bg-red-50 p-3 text-xs text-red-800">{{ certification.error_data }}</pre>
                        </div>
                    </div>

                    <!-- Steps Timeline -->
                    <div class="overflow-hidden bg-white shadow-sm sm:rounded-lg">
                        <div class="border-b border-gray-200 px-4 py-5 sm:px-6">
                            <h3 class="text-lg font-medium leading-6 text-gray-900">Pasos</h3>
                        </div>
                        <div class="p-4">
                            <ol class="space-y-4">
                                <li v-for="(step, index) in steps" :key="index" class="flex items-start">
                                    <div class="mr-3 mt-0.5 flex-shrink-0">
                                        <!-- Completed -->
                                        <div v-if="getStepStatus(index) === 'completed'" class="flex h-6 w-6 items-center justify-center rounded-full bg-green-500">
                                            <svg class="h-4 w-4 text-white" fill="currentColor" viewBox="0 0 20 20">
                                                <path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd" />
                                            </svg>
                                        </div>
                                        <!-- Running -->
                                        <div v-else-if="getStepStatus(index) === 'running'" class="flex h-6 w-6 items-center justify-center rounded-full bg-blue-500">
                                            <svg class="h-4 w-4 animate-spin text-white" fill="none" viewBox="0 0 24 24">
                                                <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
                                                <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                            </svg>
                                        </div>
                                        <!-- Failed -->
                                        <div v-else-if="getStepStatus(index) === 'failed'" class="flex h-6 w-6 items-center justify-center rounded-full bg-red-500">
                                            <svg class="h-4 w-4 text-white" fill="currentColor" viewBox="0 0 20 20">
                                                <path fill-rule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clip-rule="evenodd" />
                                            </svg>
                                        </div>
                                        <!-- Pending -->
                                        <div v-else class="flex h-6 w-6 items-center justify-center rounded-full border-2 border-gray-300 bg-white">
                                            <span class="text-xs text-gray-400">{{ index + 1 }}</span>
                                        </div>
                                    </div>
                                    <div>
                                        <p class="text-sm font-medium" :class="getStepStatus(index) === 'completed' ? 'text-green-800' : getStepStatus(index) === 'failed' ? 'text-red-800' : getStepStatus(index) === 'running' ? 'text-blue-800' : 'text-gray-500'">
                                            {{ step }}
                                        </p>
                                    </div>
                                </li>
                            </ol>
                        </div>
                    </div>

                    <!-- Logs -->
                    <div class="overflow-hidden bg-white shadow-sm sm:rounded-lg">
                        <div class="border-b border-gray-200 px-4 py-5 sm:px-6">
                            <h3 class="text-lg font-medium leading-6 text-gray-900">Logs</h3>
                        </div>
                        <div v-if="logs.length" class="max-h-[600px] divide-y divide-gray-100 overflow-y-auto">
                            <div v-for="log in logs" :key="log.id" class="px-4 py-3">
                                <div class="flex items-center justify-between">
                                    <span class="text-xs font-medium" :class="logStatusColors[log.status] || 'text-gray-600'">
                                        {{ log.status?.toUpperCase() }}
                                    </span>
                                    <span class="text-xs text-gray-400">{{ log.created_at }}</span>
                                </div>
                                <p class="mt-1 text-sm text-gray-700">{{ log.message }}</p>
                                <p v-if="log.step !== null" class="mt-0.5 text-xs text-gray-400">Paso {{ log.step }}</p>
                            </div>
                        </div>
                        <div v-else class="p-6 text-center text-gray-500">
                            No hay logs registrados.
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </AuthenticatedLayout>
</template>
