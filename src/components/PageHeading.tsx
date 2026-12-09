import { useEffect, useRef } from 'react';
import { strings } from '@/strings';

/** Names the window and takes the focus when a page opens, so that keyboards and screen readers start at its top. */
export function PageHeading({ title }: { title: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = `${title} - ${strings.appName}`;
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [title]);
  return (
    <h1 ref={heading} tabIndex={-1} className="text-2xl font-bold">
      {title}
    </h1>
  );
}
