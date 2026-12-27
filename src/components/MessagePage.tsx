interface MessagePageProps {
  title: string;
  children: React.ReactNode;
  actions?: React.ReactNode;
}

/** One heading, one explanation, one way forward. Used for empty, error and result pages. */
export default function MessagePage({ title, children, actions }: MessagePageProps) {
  return (
    <div className="shell py-16 md:py-24">
      <div className="max-w-2xl space-y-5">
        <h1 className="display text-4xl md:text-5xl">{title}</h1>
        <div className="max-w-prose space-y-3 text-lg text-muted-foreground">{children}</div>
        {actions && <div className="flex flex-wrap gap-3 pt-2">{actions}</div>}
      </div>
    </div>
  );
}
