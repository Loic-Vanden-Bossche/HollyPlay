import { useState } from 'react';

interface Profile {
  name?: string | null;
  email?: string;
  picture?: string | null;
}

export function Avatar({ person }: { person: Profile }) {
  const [unavailable, setUnavailable] = useState<string>();
  const label = (person.name || person.email || 'HollyPlay').split('@')[0]!;
  const words = label.split(/[\s._-]+/u).filter(Boolean);
  const initials =
    words.length > 1
      ? Array.from(words[0]!)[0]! + Array.from(words.at(-1)!)[0]!
      : Array.from(label).slice(0, 2).join('');
  const picture = person.picture;
  return (
    <span aria-hidden="true" className="hp-avatar">
      {picture && picture !== unavailable ? (
        <img
          alt=""
          decoding="async"
          referrerPolicy="no-referrer"
          src={picture}
          onError={() => setUnavailable(picture)}
        />
      ) : (
        <span data-initials={initials.toUpperCase()} />
      )}
    </span>
  );
}
