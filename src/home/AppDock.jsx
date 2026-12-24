// =====================================================================
// 방 목록 화면 맨 아래 고정 박스 줄 (나만 쓰는 작은 앱들)
// 새 앱을 붙이려면 아래 APPS 에 한 줄 넣고, App.jsx 의 dockApp 에서 그 화면을 열면 된다.
// 4칸이 기본이고, 앱이 4개보다 많아지면 옆으로 넘긴다.
// =====================================================================
import { DiaryAppIcon } from '../diary/Diary';
import { WakeAppIcon } from '../wake/Wake';

const APPS = [
  { id: 'diary', label: '일기', Icon: DiaryAppIcon },
  { id: 'wake', label: '기상', Icon: WakeAppIcon },
];
const SLOTS = 4;

export default function AppDock({ onOpen }) {
  const empty = Math.max(0, SLOTS - APPS.length);
  return (
    <nav className="app-dock" aria-label="내 도구">
      {APPS.map(({ id, label, Icon }) => (
        <button key={id} className="dock-app" onClick={() => onOpen(id)}>
          <span className="dock-box on"><Icon /></span>
          <span>{label}</span>
        </button>
      ))}
      {Array.from({ length: empty }, (_, i) => (
        <div key={i} className="dock-app empty" aria-hidden="true">
          <span className="dock-box">+</span>
          <span>준비 중</span>
        </div>
      ))}
    </nav>
  );
}
