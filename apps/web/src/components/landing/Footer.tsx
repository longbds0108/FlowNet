import { FlowNetLogo } from '../ui/Logo'
import { footerColumns } from '../../data/landingContent'

export function Footer() {
  return (
    <footer className="footer">
      <div className="container">
        <div className="footer__top">
          <div className="footer__brand">
            <FlowNetLogo />
            <p className="footer__tagline">Settle more with less liquidity.</p>
            <p className="caption">Multilateral settlement designed for Stellar.</p>
          </div>
          <nav className="footer__cols" aria-label="Footer">
            {footerColumns.map((col) => (
              <div key={col.title} className="footer__col">
                <h2 className="footer__h">{col.title}</h2>
                <ul>
                  {col.links.map((l) => {
                    const external = /^https?:\/\//.test(l.href)
                    const file = l.href.startsWith('/data/')
                    return (
                      <li key={l.label}>
                        <a
                          href={l.href}
                          {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                          {...(file ? { download: '' } : {})}
                        >
                          {l.label}
                          {external && <span className="sr-only"> (opens in a new tab)</span>}
                        </a>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
          </nav>
        </div>
        <div className="footer__bottom">
          <p>© 2026 FlowNet</p>
          <p>Testnet environment. For demonstration and testing purposes only.</p>
        </div>
      </div>
    </footer>
  )
}
