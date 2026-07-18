import { Link } from 'react-router-dom';
import '../../../styles/admin-review.css';

export function ReviewShell({
  crumbs,
  title,
  children,
}: {
  crumbs: Array<{ label: string; to?: string }>;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="admin-review">
      <nav className="admin-review__crumbs" aria-label="Breadcrumb">
        {crumbs.map((crumb, index) => (
          <span key={`${crumb.label}-${index}`} className="admin-review__crumb">
            {index > 0 ? <span className="admin-review__crumb-sep">/</span> : null}
            {crumb.to ? <Link to={crumb.to}>{crumb.label}</Link> : <span>{crumb.label}</span>}
          </span>
        ))}
      </nav>
      <h1 className="admin-review__title">{title}</h1>
      {children}
    </div>
  );
}

export function ReviewTable({
  headers,
  children,
}: {
  headers: string[];
  children: React.ReactNode;
}) {
  return (
    <div className="admin-review__table-wrap">
      <table className="admin-review__table">
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function FullTextBlock({ label, text }: { label: string; text: string }) {
  return (
    <section className="admin-review__block">
      <h2 className="admin-review__block-title">{label}</h2>
      <pre className="admin-review__pre">{text}</pre>
    </section>
  );
}
