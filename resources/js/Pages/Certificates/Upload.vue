<script setup>
import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout.vue';
import InputError from '@/Components/InputError.vue';
import InputLabel from '@/Components/InputLabel.vue';
import TextInput from '@/Components/TextInput.vue';
import PrimaryButton from '@/Components/PrimaryButton.vue';
import { Head, Link, useForm } from '@inertiajs/vue3';

const props = defineProps({
    company: Object,
});

const form = useForm({
    pfx_file: null,
    pfx_password: '',
});

const submit = () => {
    form.post(route('certificates.store', props.company.id));
};
</script>

<template>
    <Head title="Subir Certificado PFX" />

    <AuthenticatedLayout>
        <template #header>
            <h2 class="text-xl font-semibold leading-tight text-gray-800">Subir Certificado PFX</h2>
        </template>

        <div class="py-12">
            <div class="mx-auto max-w-2xl sm:px-6 lg:px-8">
                <div class="overflow-hidden bg-white p-6 shadow-sm sm:rounded-lg">
                    <!-- Company Info -->
                    <div class="mb-6 rounded-lg bg-gray-50 p-4">
                        <h3 class="text-sm font-medium text-gray-500">Empresa</h3>
                        <p class="mt-1 text-lg font-semibold text-gray-900">{{ company.razon_social }}</p>
                        <p class="text-sm text-gray-500">{{ company.rut }}</p>
                    </div>

                    <form @submit.prevent="submit" class="space-y-6">
                        <!-- PFX File -->
                        <div>
                            <InputLabel for="pfx_file" value="Archivo PFX (.pfx o .p12)" />
                            <input
                                id="pfx_file"
                                type="file"
                                accept=".pfx,.p12"
                                @input="form.pfx_file = $event.target.files[0]"
                                class="mt-1 block w-full text-sm text-gray-500 file:mr-4 file:rounded-md file:border-0 file:bg-indigo-50 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-indigo-700 hover:file:bg-indigo-100"
                                required
                            />
                            <InputError :message="form.errors.pfx_file" class="mt-2" />
                        </div>

                        <!-- PFX Password -->
                        <div>
                            <InputLabel for="pfx_password" value="Contrasena del PFX" />
                            <TextInput id="pfx_password" v-model="form.pfx_password" type="password" class="mt-1 block w-full" required />
                            <InputError :message="form.errors.pfx_password" class="mt-2" />
                        </div>

                        <!-- Progress -->
                        <div v-if="form.progress" class="h-2 w-full rounded-full bg-gray-200">
                            <div class="h-2 rounded-full bg-indigo-600 transition-all" :style="{ width: form.progress.percentage + '%' }"></div>
                        </div>

                        <!-- Actions -->
                        <div class="flex items-center justify-end space-x-4">
                            <Link :href="route('companies.show', company.id)" class="text-sm text-gray-600 hover:text-gray-900">Cancelar</Link>
                            <PrimaryButton :disabled="form.processing">
                                Subir Certificado
                            </PrimaryButton>
                        </div>
                    </form>
                </div>
            </div>
        </div>
    </AuthenticatedLayout>
</template>
