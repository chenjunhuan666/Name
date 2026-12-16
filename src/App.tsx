import { NavLink, Outlet } from 'react-router-dom';
import { DaoistAtmosphere } from './components/DaoistAtmosphere';
import { DaoistAudioControls } from './components/DaoistAudioControls';
import { BrandSeal, DaoistDivider } from './components/DaoistOrnaments';
import { DaoistRouteTransition } from './components/DaoistRouteTransition';

const navigation = [
  { to: '/', label: '起名首页', end: true },
  { to: '/analysis', label: '八字分析' },
  { to: '/names', label: '姓名推荐' },
  { to: '/records', label: '本地记录' },
];

export function App() {
  return (
    <div className="siteFrame">
      <DaoistAtmosphere />
      <a
        className="skipLink"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById('main-content')?.focus();
        }}
      >
        跳到主要内容
      </a>
      <header className="siteHeader">
        <div className="headerInner">
          <NavLink className="brand" to="/" aria-label="返回起名首页">
            <BrandSeal />
            <span>
              <strong>传统文化宝宝起名</strong>
              <small>道法自然 · 字有根 · 名有据</small>
            </span>
          </NavLink>

          <nav className="mainNav" aria-label="主要导航">
            {navigation.map((item) => (
              <NavLink
                key={item.to}
                className={({ isActive }) =>
                  isActive ? 'navLink navLink--active' : 'navLink'
                }
                end={item.end}
                to={item.to}
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="headerActions">
            <DaoistAudioControls />
            <span className="versionBadge">V2 · 可追溯本地计算</span>
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1}>
        <DaoistRouteTransition>
          <Outlet />
        </DaoistRouteTransition>
      </main>

      <footer className="siteFooter">
        <div className="footerOrnament">
          <DaoistDivider label="天人合一 · 归藏有据" />
        </div>
        <div className="footerInner">
          <p>传统文化规则与现代审美结合的姓名推荐工具</p>
          <p>
            分析结果用于文化参考，不代表命运判断；出生信息仅在本地处理。
          </p>
          <a href={`${import.meta.env.BASE_URL}about.html`}>方法、数据与隐私说明</a>
          <a href={`${import.meta.env.BASE_URL}knowledge/`}>传统文化知识</a>
        </div>
      </footer>
    </div>
  );
}
