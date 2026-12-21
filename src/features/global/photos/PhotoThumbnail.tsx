import { useEffect, useState } from 'react';
import { ImageOff } from 'lucide-react';

interface PhotoThumbnailProps {
  blob: Blob | null;
  alt: string;
  className?: string;
}

/**
 * Renderuje miniaturę z lokalnego Bloba z gwarantowanym URL.revokeObjectURL() przy odmontowaniu.
 */
export function PhotoThumbnail({ blob, alt, className = '' }: PhotoThumbnailProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!blob) {
      setObjectUrl(null);
      return;
    }
    const url = URL.createObjectURL(blob);
    setObjectUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [blob]);

  if (!objectUrl) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#0F1318] text-[#8896AA] ${className}`}
        aria-label={alt}
      >
        <ImageOff className="w-5 h-5" aria-hidden="true" />
        <span className="text-[11px] mt-1">Tylko metadane</span>
      </div>
    );
  }

  return (
    <img
      src={objectUrl}
      alt={alt}
      loading="lazy"
      decoding="async"
      className={`object-cover bg-[#0F1318] ${className}`}
    />
  );
}
