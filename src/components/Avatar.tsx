export function Avatar({ name, me = false }: { name: string; me?: boolean }) {
  return (
    <span className={me ? "avatar avatar-me" : "avatar avatar-friend"} aria-hidden="true">
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}
