import Image from "next/image";
import Tibeb from "@/components/Tibeb";

interface AuthPageProps {
  title: string;
  photo: { src: string; position?: string };
  children: React.ReactNode;
}

export default function AuthPage({ title, photo, children }: AuthPageProps) {
  return (
    <div className="-mb-20 grid md:min-h-[calc(100dvh-4.5rem)] md:grid-cols-2">
      <div className="relative h-40 md:h-auto">
        <Image
          src={photo.src}
          alt=""
          fill
          preload
          sizes="(min-width: 768px) 50vw, 100vw"
          className="object-cover"
          style={{ objectPosition: photo.position }}
        />
        <Tibeb className="absolute inset-x-0 bottom-0 md:hidden" />
      </div>
      <div className="px-[clamp(1rem,6vw,6rem)] py-10 md:self-center md:py-16">
        <div className="max-w-md">
          <h1 className="display text-4xl md:text-5xl">{title}</h1>
          <div className="mt-8">{children}</div>
        </div>
      </div>
    </div>
  );
}
