import { Phone } from 'lucide-react';
import { SUPPORT_PHONES } from '@/lib/supportContacts';
import '../../styles/support-menu.css';

export function SupportCallStrip() {
  return (
    <aside className="support-call-strip" aria-label="Call support">
      <p className="support-call-strip__label">Need help? Call us</p>
      <div className="support-call-strip__numbers">
        {SUPPORT_PHONES.map((phone) => (
          <a
            className="support-call-strip__link"
            href={phone.href}
            key={phone.href}
          >
            <span className="support-call-strip__icon" aria-hidden="true">
              <Phone size={16} />
            </span>
            <span className="support-call-strip__copy">
              <span className="support-call-strip__action">Call</span>
              <span className="support-call-strip__value">{phone.label}</span>
            </span>
          </a>
        ))}
      </div>
    </aside>
  );
}
