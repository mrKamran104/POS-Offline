import { useRef } from 'react';
import { Button } from '@/components/ui/button';
import { SetupField } from '@/components/setup/SetupForm';
import { logoUploadHint, readLogoFileAsDataUrl, validateLogoFile } from '@/lib/logoAsset';
import { Upload, X } from 'lucide-react';

type ShopLogoFieldProps = {
  previewSrc: string | null;
  onPickFile: (dataUrl: string) => void;
  onRemove: () => void;
  onFileError?: (message: string) => void;
  disabled?: boolean;
};

export function ShopLogoField({
  previewSrc,
  onPickFile,
  onRemove,
  onFileError,
  disabled = false,
}: ShopLogoFieldProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const validationError = validateLogoFile(file);
    if (validationError) {
      onFileError?.(validationError);
      return;
    }

    try {
      const dataUrl = await readLogoFileAsDataUrl(file);
      onPickFile(dataUrl);
    } catch (err) {
      onFileError?.(err instanceof Error ? err.message : 'Could not read logo file');
    }
  };

  return (
    <SetupField
      label="Shop logo"
      hint={
        disabled
          ? 'This logo cannot be changed here'
          : `${logoUploadHint()} — enable Logo under Show on receipt`
      }
      className="sm:col-span-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="hidden"
          onChange={handleFileChange}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9"
          disabled={disabled}
          onClick={() => fileInputRef.current?.click()}
        >
          <Upload className="mr-1.5 h-3.5 w-3.5" />
          {previewSrc ? 'Change logo' : 'Upload logo'}
        </Button>
        {previewSrc ? (
          <>
            <div className="h-9 w-14 shrink-0 overflow-hidden rounded border bg-muted/40 flex items-center justify-center">
              <img src={previewSrc} alt="Logo preview" className="max-h-8 max-w-full object-contain" />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-9 text-destructive hover:text-destructive"
              disabled={disabled}
              onClick={onRemove}
            >
              <X className="mr-1 h-3.5 w-3.5" />
              Remove
            </Button>
          </>
        ) : null}
      </div>
    </SetupField>
  );
}
