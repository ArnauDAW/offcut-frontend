import { Icon } from '../../../shared/panel/icon';
import { Dialogs } from '../../../shared/panel/dialogs';
import { Component, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { GalleryImage, SalonServiceApi } from '../../../core/services/salon-service';

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_DIMENSION = 1400;
const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

@Component({
  selector: 'app-admin-galeria',
  imports: [Icon],
  templateUrl: './admin-galeria.html',
  styleUrl: './admin-galeria.css',
})
export class AdminGaleria {
  private readonly dialogs = inject(Dialogs);
  private readonly api = inject(SalonServiceApi);

  readonly images = signal<GalleryImage[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly message = signal('');
  readonly uploading = signal(0);
  readonly busy = signal(false);
  readonly dragIndex = signal<number | null>(null);

  constructor() {
    this.load();
  }

  imageUrl(image: GalleryImage): string {
    return this.api.galleryImageUrl(image);
  }

  load(): void {
    this.loading.set(true);
    this.error.set('');

    this.api.getGallery().subscribe({
      next: (images) => {
        this.images.set(images ?? []);
        this.loading.set(false);
      },
      error: () => {
        this.error.set('No se ha podido cargar la galería. Comprueba que el backend está funcionando.');
        this.loading.set(false);
      },
    });
  }

  // SUBIDA

  async onFilesSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';

    if (files.length === 0) return;

    this.error.set('');
    this.message.set('');

    const rejected = files.filter((file) => !ACCEPTED_TYPES.includes(file.type));
    const valid = files.filter((file) => ACCEPTED_TYPES.includes(file.type));

    if (rejected.length) {
      this.error.set(`Formato no permitido: ${rejected.map((file) => file.name).join(', ')}. Usa JPG, PNG o WEBP.`);
    }

    let uploaded = 0;
    this.uploading.set(valid.length);

    for (const file of valid) {
      try {
        // Se reduce la foto antes de subirla: las fotos del móvil pesan varios MB
        // y harían la web lenta para los clientes.
        const prepared = await this.prepareImage(file);

        if (prepared.blob.size > MAX_UPLOAD_BYTES) {
          this.error.set(`«${file.name}» supera los 5 MB incluso tras optimizarla.`);
          continue;
        }

        const image = await firstValueFrom(this.api.uploadGalleryImage(prepared.blob, prepared.name, null));
        this.images.update((items) => [...items, image]);
        uploaded++;
      } catch (error: unknown) {
        const message = (error as { error?: { message?: string } })?.error?.message;
        this.error.set(message ?? `No se ha podido subir «${file.name}».`);
      } finally {
        this.uploading.update((count) => count - 1);
      }
    }

    if (uploaded) {
      this.message.set(uploaded === 1 ? 'Imagen añadida a la galería.' : `${uploaded} imágenes añadidas a la galería.`);
    }
  }

  private async prepareImage(file: File): Promise<{ blob: Blob; name: string }> {
    let bitmap: ImageBitmap;

    try {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      return { blob: file, name: file.name };
    }

    const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));

    if (scale === 1 && file.size <= 600 * 1024) {
      bitmap.close();
      return { blob: file, name: file.name };
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.82));

    return blob
      ? { blob, name: file.name.replace(/\.[^.]+$/, '') + (blob.type === 'image/webp' ? '.webp' : '.jpg') }
      : { blob: file, name: file.name };
  }

  // TÍTULO

  saveTitle(image: GalleryImage, value: string): void {
    const title = value.trim() || null;

    if (title === (image.title ?? null)) return;

    this.api.updateGalleryTitle(image.id, title).subscribe({
      next: (updated) => {
        this.images.update((items) => items.map((item) => (item.id === updated.id ? updated : item)));
        this.message.set('Título actualizado.');
      },
      error: (error) => this.error.set(error.error?.message ?? 'No se ha podido guardar el título.'),
    });
  }

  // ORDEN

  move(index: number, step: number): void {
    const target = index + step;
    const items = [...this.images()];

    if (target < 0 || target >= items.length) return;

    [items[index], items[target]] = [items[target], items[index]];
    this.saveOrder(items);
  }

  onDragStart(index: number): void {
    this.dragIndex.set(index);
  }

  onDrop(index: number, event: DragEvent): void {
    event.preventDefault();
    const from = this.dragIndex();
    this.dragIndex.set(null);

    if (from === null || from === index) return;

    const items = [...this.images()];
    const [moved] = items.splice(from, 1);
    items.splice(index, 0, moved);
    this.saveOrder(items);
  }

  private saveOrder(items: GalleryImage[]): void {
    const previous = this.images();

    // Se muestra el nuevo orden al instante y se revierte si el servidor falla.
    this.images.set(items);
    this.busy.set(true);

    this.api.reorderGallery(items.map((item) => item.id)).subscribe({
      next: (saved) => {
        this.images.set(saved);
        this.busy.set(false);
        this.message.set('Orden guardado. Así se verá en la web.');
      },
      error: (error) => {
        this.images.set(previous);
        this.busy.set(false);
        this.error.set(error.error?.message ?? 'No se ha podido guardar el orden.');
      },
    });
  }

  // BORRADO

  async remove(image: GalleryImage): Promise<void> {
    const confirmed = await this.dialogs.confirm({
      title: '¿Eliminar esta foto?',
      message: 'Dejará de verse en la web.',
      confirmLabel: 'Eliminar',
      danger: true,
    });
    if (!confirmed) return;

    this.busy.set(true);

    this.api.deleteGalleryImage(image.id).subscribe({
      next: () => {
        this.images.update((items) => items.filter((item) => item.id !== image.id));
        this.busy.set(false);
        this.message.set('Imagen eliminada.');
      },
      error: (error) => {
        this.busy.set(false);
        this.error.set(error.error?.message ?? 'No se ha podido eliminar la imagen.');
      },
    });
  }

  formatSize(bytes: number): string {
    return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
  }
}
