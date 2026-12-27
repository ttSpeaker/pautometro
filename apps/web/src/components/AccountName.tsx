import React from 'react';

interface Props {
  id: string;
  name: string;
  /** Ids con ficha propia. */
  pages: ReadonlySet<string>;
}

/** Nombre de una cuenta, con enlace a su ficha si la tiene. */
export const AccountName: React.FC<Props> = ({ id, name, pages }) =>
  pages.has(id) ? (
    <a href={`/cuenta/${id.replace(':', '-')}`} className="hover:underline">
      {name}
    </a>
  ) : (
    <>{name}</>
  );
