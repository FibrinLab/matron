import type { ReactNode } from "react";

/** A window, as they were in 1995. */
export function Window({
  title, id, level = 2, className = "", children,
}: { title: string; id?: string; level?: 1 | 2 | 3; className?: string; children: ReactNode }) {
  const Heading = `h${level}` as const;
  return (
    <section id={id} className={`window ${className}`} aria-label={title}>
      <header className="title-bar">
        <Heading>{title}</Heading>
        <span className="title-buttons" aria-hidden="true">
          <i>_</i>
          <i>□</i>
          <i>×</i>
        </span>
      </header>
      <div className="window-body">{children}</div>
    </section>
  );
}
