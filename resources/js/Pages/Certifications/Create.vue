<script setup>
import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout.vue';
import InputError from '@/Components/InputError.vue';
import InputLabel from '@/Components/InputLabel.vue';
import PrimaryButton from '@/Components/PrimaryButton.vue';
import { Head, Link, useForm } from '@inertiajs/vue3';

const props = defineProps({
    companies: Array,
    types: Object,
});

const form = useForm({
    company_id: '',
    types: [],
});

const toggleType = (type) => {
    const idx = form.types.indexOf(type);
    if (idx === -1) {
        form.types.push(type);
    } else {
        form.types.splice(idx, 1);
    }
};

const submit = () => {
    form.post(route('certifications.store'));
};
</script>

<template>
    <Head title="Nueva Certificacion" />

    <AuthenticatedLayout>
        <template #header>
            <h2 class="text-xl font-semibold leading-tight text-gray-800">Nueva Certificacion</h2>
        </template>

        <div class="py-12">
            <div class="mx-auto max-w-3xl sm:px-6 lg:px-8">
                <div class="overflow-hidden bg-white p-6 shadow-sm sm:rounded-lg">
                    <form @submit.prevent="submit" class="space-y-6">
                        <!-- Company Selection -->
                        <div>
                            <InputLabel for="company_id" value="Empresa" />
                            <select
                                id="company_id"
                                v-model="form.company_id"
                                class="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500 sm:text-sm"
                                required
                            >
                                <option value="">Seleccione una empresa...</option>
                                <option v-for="company in companies" :key="company.id" :value="company.id">
                                    {{ company.razon_social }} ({{ company.rut }})
                                </option>
                            </select>
                            <InputError :message="form.errors.company_id" class="mt-2" />
                            <p v-if="!companies.length" class="mt-2 text-sm text-yellow-600">
                                No hay empresas con certificado PFX activo. Suba un PFX primero.
                            </p>
                        </div>

                        <!-- Type Selection -->
                        <div>
                            <InputLabel value="Tipos de Certificacion" />
                            <p class="mt-1 text-sm text-gray-500">Seleccione uno o mas tipos de certificacion.</p>
                            <InputError :message="form.errors.types" class="mt-2" />

                            <div class="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <button
                                    v-for="(label, key) in types"
                                    :key="key"
                                    type="button"
                                    @click="toggleType(key)"
                                    class="rounded-lg border-2 px-4 py-3 text-left transition"
                                    :class="form.types.includes(key) ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-gray-200 hover:border-gray-300 text-gray-700'"
                                >
                                    <div class="flex items-center justify-between">
                                        <span class="text-sm font-medium">{{ label }}</span>
                                        <svg v-if="form.types.includes(key)" class="h-5 w-5 text-indigo-600" fill="currentColor" viewBox="0 0 20 20">
                                            <path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd" />
                                        </svg>
                                    </div>
                                    <p class="mt-1 text-xs text-gray-500">{{ key }}</p>
                                </button>
                            </div>
                        </div>

                        <!-- Actions -->
                        <div class="flex items-center justify-end space-x-4">
                            <Link :href="route('certifications.index')" class="text-sm text-gray-600 hover:text-gray-900">Cancelar</Link>
                            <PrimaryButton :disabled="form.processing || !form.types.length || !form.company_id">
                                Iniciar Certificacion
                            </PrimaryButton>
                        </div>
                    </form>
                </div>
            </div>
        </div>
    </AuthenticatedLayout>
</template>
