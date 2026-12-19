import Image from 'next/image';
import { cx } from './ui';

/**
 * Activos de identidad originales (brand/*.png, copiados sin modificar a public/).
 * Los PNG tienen fondo negro puro: siempre se montan sobre una placa negra para
 * que no aparezca un recuadro sobre las superficies tintadas.
 */

export function Emblem({
  size = 32,
  className,
  breathe = false,
  priority = false,
}: {
  size?: number;
  className?: string;
  breathe?: boolean;
  priority?: boolean;
}) {
  return (
    <span
      className={cx('inline-flex shrink-0 bg-void', className)}
      style={{ width: size, height: size }}
    >
      <Image
        src="/brand/lisa-emblem.png"
        alt=""
        width={size}
        height={size}
        priority={priority}
        className={cx('size-full object-contain', breathe && 'lisa-breathe')}
      />
    </span>
  );
}

/** Wordmark recortado por encuadre CSS (object-cover); el archivo original no se altera. */
export function Wordmark({ width = 120, className }: { width?: number; className?: string }) {
  const height = Math.round(width / 3.9);
  return (
    <span className={cx('inline-flex bg-void', className)} style={{ width, height }}>
      <Image
        src="/brand/lisa-wordmark.png"
        alt="LISA · Intelligence Systems"
        width={width}
        height={height}
        className="size-full object-cover"
      />
    </span>
  );
}
