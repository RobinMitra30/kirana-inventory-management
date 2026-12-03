import { useEffect } from 'react';

export function usePageMeta(title: string, description: string) {
  useEffect(() => {
    if (typeof document === 'undefined') return;

    document.title = title;

    let meta = document.querySelector('meta[name="description"]') as HTMLMetaElement | null;
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'description';
      document.head.appendChild(meta);
    }
    meta.content = description;

    let ogTitle = document.querySelector('meta[property="og:title"]') as HTMLMetaElement | null;
    if (ogTitle) {
      ogTitle.content = title;
    }

    let ogDesc = document.querySelector('meta[property="og:description"]') as HTMLMetaElement | null;
    if (ogDesc) {
      ogDesc.content = description;
    }
  }, [title, description]);
}
