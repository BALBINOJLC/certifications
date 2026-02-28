<script setup>
import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout.vue';
import InputError from '@/Components/InputError.vue';
import InputLabel from '@/Components/InputLabel.vue';
import TextInput from '@/Components/TextInput.vue';
import PrimaryButton from '@/Components/PrimaryButton.vue';
import { Head, Link, useForm } from '@inertiajs/vue3';

const props = defineProps({
    company: {
        type: Object,
        default: null,
    },
});

const isEditing = !!props.company;

const form = useForm({
    rut: props.company?.rut || '',
    razon_social: props.company?.razon_social || '',
    giro: props.company?.giro || '',
    direccion: props.company?.direccion || '',
    comuna: props.company?.comuna || '',
    ciudad: props.company?.ciudad || '',
    telefono: props.company?.telefono || '',
    email: props.company?.email || '',
    codigo_actividad: props.company?.codigo_actividad || '',
    resolution_date: props.company?.resolution_date || '',
    resolution_number: props.company?.resolution_number || '',
    pfx_file: null,
    pfx_password: '',
});

const submit = () => {
    if (isEditing) {
        form.put(route('companies.update', props.company.id));
    } else {
        form.post(route('companies.store'));
    }
};
</script>

<template>
    <Head :title="isEditing ? 'Editar Empresa' : 'Nueva Empresa'" />

    <AuthenticatedLayout>
        <template #header>
            <h2 class="text-xl font-semibold leading-tight text-gray-800">
                {{ isEditing ? 'Editar Empresa' : 'Nueva Empresa' }}
            </h2>
        </template>

        <div class="py-12">
            <div class="mx-auto max-w-3xl sm:px-6 lg:px-8">
                <div class="overflow-hidden bg-white p-6 shadow-sm sm:rounded-lg">
                    <form @submit.prevent="submit" class="space-y-6">
                        <!-- RUT -->
                        <div>
                            <InputLabel for="rut" value="RUT" />
                            <TextInput id="rut" v-model="form.rut" type="text" class="mt-1 block w-full" :disabled="isEditing" placeholder="12345678-9" required />
                            <InputError :message="form.errors.rut" class="mt-2" />
                        </div>

                        <!-- Razon Social -->
                        <div>
                            <InputLabel for="razon_social" value="Razon Social" />
                            <TextInput id="razon_social" v-model="form.razon_social" type="text" class="mt-1 block w-full" required />
                            <InputError :message="form.errors.razon_social" class="mt-2" />
                        </div>

                        <!-- Giro -->
                        <div>
                            <InputLabel for="giro" value="Giro" />
                            <TextInput id="giro" v-model="form.giro" type="text" class="mt-1 block w-full" />
                            <InputError :message="form.errors.giro" class="mt-2" />
                        </div>

                        <div class="grid grid-cols-1 gap-6 sm:grid-cols-2">
                            <!-- Direccion -->
                            <div>
                                <InputLabel for="direccion" value="Direccion" />
                                <TextInput id="direccion" v-model="form.direccion" type="text" class="mt-1 block w-full" />
                                <InputError :message="form.errors.direccion" class="mt-2" />
                            </div>

                            <!-- Comuna -->
                            <div>
                                <InputLabel for="comuna" value="Comuna" />
                                <TextInput id="comuna" v-model="form.comuna" type="text" class="mt-1 block w-full" />
                                <InputError :message="form.errors.comuna" class="mt-2" />
                            </div>

                            <!-- Ciudad -->
                            <div>
                                <InputLabel for="ciudad" value="Ciudad" />
                                <TextInput id="ciudad" v-model="form.ciudad" type="text" class="mt-1 block w-full" />
                                <InputError :message="form.errors.ciudad" class="mt-2" />
                            </div>

                            <!-- Telefono -->
                            <div>
                                <InputLabel for="telefono" value="Telefono" />
                                <TextInput id="telefono" v-model="form.telefono" type="text" class="mt-1 block w-full" />
                                <InputError :message="form.errors.telefono" class="mt-2" />
                            </div>
                        </div>

                        <!-- Email -->
                        <div>
                            <InputLabel for="email" value="Email" />
                            <TextInput id="email" v-model="form.email" type="email" class="mt-1 block w-full" />
                            <InputError :message="form.errors.email" class="mt-2" />
                        </div>

                        <!-- Codigo Actividad -->
                        <div>
                            <InputLabel for="codigo_actividad" value="Codigo de Actividad Economica" />
                            <TextInput id="codigo_actividad" v-model="form.codigo_actividad" type="text" class="mt-1 block w-full" />
                            <InputError :message="form.errors.codigo_actividad" class="mt-2" />
                        </div>

                        <div class="grid grid-cols-1 gap-6 sm:grid-cols-2">
                            <!-- Resolution Date -->
                            <div>
                                <InputLabel for="resolution_date" value="Fecha de Resolucion" />
                                <TextInput id="resolution_date" v-model="form.resolution_date" type="date" class="mt-1 block w-full" />
                                <InputError :message="form.errors.resolution_date" class="mt-2" />
                            </div>

                            <!-- Resolution Number -->
                            <div>
                                <InputLabel for="resolution_number" value="Numero de Resolucion" />
                                <TextInput id="resolution_number" v-model="form.resolution_number" type="number" class="mt-1 block w-full" />
                                <InputError :message="form.errors.resolution_number" class="mt-2" />
                            </div>
                        </div>

                        <!-- PFX Upload (only on create) -->
                        <div v-if="!isEditing" class="rounded-lg border border-gray-200 bg-gray-50 p-4">
                            <h3 class="mb-3 text-sm font-medium text-gray-700">Certificado Digital PFX (opcional)</h3>
                            <div class="space-y-4">
                                <div>
                                    <InputLabel for="pfx_file" value="Archivo PFX" />
                                    <input
                                        id="pfx_file"
                                        type="file"
                                        accept=".pfx,.p12"
                                        @input="form.pfx_file = $event.target.files[0]"
                                        class="mt-1 block w-full text-sm text-gray-500 file:mr-4 file:rounded-md file:border-0 file:bg-indigo-50 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-indigo-700 hover:file:bg-indigo-100"
                                    />
                                    <InputError :message="form.errors.pfx_file" class="mt-2" />
                                </div>
                                <div>
                                    <InputLabel for="pfx_password" value="Contrasena PFX" />
                                    <TextInput id="pfx_password" v-model="form.pfx_password" type="password" class="mt-1 block w-full" />
                                    <InputError :message="form.errors.pfx_password" class="mt-2" />
                                </div>
                            </div>
                        </div>

                        <!-- Actions -->
                        <div class="flex items-center justify-end space-x-4">
                            <Link :href="route('companies.index')" class="text-sm text-gray-600 hover:text-gray-900">Cancelar</Link>
                            <PrimaryButton :disabled="form.processing">
                                {{ isEditing ? 'Guardar Cambios' : 'Crear Empresa' }}
                            </PrimaryButton>
                        </div>
                    </form>
                </div>
            </div>
        </div>
    </AuthenticatedLayout>
</template>
