// Настройки ведущего: время на ход и автобросок. В лобби и посреди партии (меню → Ведущий).

import type { Pace, RoomSettings, SeatPolicy } from '../proto';
import { conn } from '../client/conn';
import { Icon } from './icons';
import { L } from '../i18n/l';

const paces = (): [Pace, string][] => [
  ['calm', L('Спокойный', 'Баяу', 'Calm')],
  ['normal', L('Обычный', 'Қалыпты', 'Normal')],
  ['fast', L('Быстрый', 'Жылдам', 'Fast')],
  ['turbo', L('Турбо', 'Турбо', 'Turbo')],
];
const paceHint = (): Record<Pace, string> => ({
  calm: L('Боты и автоход ждут дольше — все успевают досмотреть и прочитать.', 'Боттар мен авто жүріс ұзағырақ күтеді — бәрі көріп, оқып үлгереді.', 'Bots and auto-moves wait longer, so everyone can watch and read.'),
  normal: L('Обычные паузы между действиями.', 'Әрекеттер арасындағы әдеттегі үзілістер.', 'Normal pauses between actions.'),
  fast: L('Короткие паузы — для тех, кто уже знает игру.', 'Қысқа үзілістер — ойынды білетіндерге.', 'Short pauses, for players who know the game.'),
  turbo: L('Всё сразу: боты ходят мгновенно, кубики и заставки короткие. Сцена налёта — только на общем экране.', 'Бәрі бірден: боттар лезде жүреді, сүйек пен заставкалар қысқа. Шабуыл көрінісі — тек ортақ экранда.', 'Everything at once: bots move instantly, dice and intros are short. Raid scenes play only on the shared screen.'),
});

const policies = (): [SeatPolicy, string][] => [
  ['off', L('Никто', 'Ешкім', 'Nobody')],
  ['friends', L('Мои друзья', 'Достарым', 'My friends')],
  ['anyone', L('Все', 'Барлығы', 'Anyone')],
];

const fmt = (s: number) =>
  s <= 0
    ? L('без таймера', 'таймерсіз', 'no timer')
    : s % 60 === 0
      ? L('{n} мин', '{n} мин', '{n} min', { n: s / 60 })
      : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function TurnSettings({ settings, editable }: { settings: RoomSettings; editable: boolean }) {
  const set = (patch: Partial<RoomSettings>) => conn.send({ t: 'settings', settings: patch });
  const sec = settings.turnSeconds ?? 180;
  const step = (d: number) => {
    const cur = sec <= 0 ? 0 : sec;
    const next = cur + d;
    set({ turnSeconds: next < 30 ? (d < 0 ? 0 : 30) : next });
  };
  return (
    <div className="stack turn-settings">
      <div className="label">{L('Время на ход', 'Жүріске уақыт', 'Time per turn')}</div>
      <div className="ts-row">
        <button className="btn icon-btn" disabled={!editable || sec <= 0} onClick={() => step(-30)} aria-label={L('Меньше', 'Азырақ', 'Less')}>
          −
        </button>
        <span className="ts-val display">{fmt(sec)}</span>
        <button className="btn icon-btn" disabled={!editable || sec >= 3600} onClick={() => step(30)} aria-label={L('Больше', 'Көбірек', 'More')}>
          +
        </button>
      </div>
      {editable && (
        <div className="seg">
          {[0, 60, 120, 180, 300].map((v) => (
            <button key={v} aria-pressed={sec === v} onClick={() => set({ turnSeconds: v })}>
              {v === 0 ? L('Выкл', 'Өшірулі', 'Off') : L('{n} мин', '{n} мин', '{n} min', { n: v / 60 })}
            </button>
          ))}
        </div>
      )}
      <p className="faint small">{L('Когда время вышло, ход заканчивается сам: кубики бросаются, лишние карты сбрасываются.', 'Уақыт біткенде жүріс өзі аяқталады: сүйек лақтырылады, артық карталар тасталады.', 'When time runs out, the turn ends by itself: dice are rolled, extra cards are discarded.')}</p>
      <div className="label">{L('Темп игры', 'Ойын қарқыны', 'Game pace')}</div>
      <div className="seg" role="group">
        {paces().map(([v, label]) => (
          <button key={v} disabled={!editable} aria-pressed={(settings.pace ?? 'normal') === v} onClick={() => set({ pace: v })}>
            {label}
          </button>
        ))}
      </div>
      <p className="faint small">{paceHint()[settings.pace ?? 'normal']}</p>
      <button className="item" disabled={!editable} onClick={() => set({ autoRoll: !settings.autoRoll })}>
        <Icon name="dice" />
        <span className="grow">
          <span className="t">{L('Автобросок кубиков', 'Сүйекті авто лақтыру', 'Auto-roll dice')}</span>
          <span className="s" style={{ display: 'block' }}>
            {settings.autoRoll ? L('Кубики бросаются сами в начале хода', 'Сүйек жүріс басында өзі лақтырылады', 'Dice roll by themselves at the start of the turn') : L('Каждый бросает кнопкой', 'Әрқайсысы түймемен лақтырады', 'Everyone rolls with the button')}
          </span>
        </span>
        <span className={`switch ${settings.autoRoll ? 'on' : ''}`} aria-hidden />
      </button>
      <div className="label">{L('Сесть вместо бота посреди партии', 'Ойын ортасында боттың орнына отыру', 'Take a bot’s seat mid-game')}</div>
      <div className="seg" role="group">
        {policies().map(([v, label]) => (
          <button key={v} disabled={!editable} aria-pressed={(settings.seatTakeover ?? 'off') === v} onClick={() => set({ seatTakeover: v })}>
            {label}
          </button>
        ))}
      </div>
      <p className="faint small">
        {(settings.seatTakeover ?? 'off') === 'off'
          ? L('Места ботов никто не займёт — боты доиграют сами.', 'Бот орындарын ешкім алмайды — боттар өздері ойнап бітіреді.', 'Nobody can take a bot’s seat; the bots play to the end.')
          : settings.seatTakeover === 'friends'
            ? L('Твои друзья могут зайти по PIN и сесть вместо бота с его картами и постройками.', 'Достарың PIN арқылы кіріп, боттың орнына оның карталары мен құрылыстарымен отыра алады.', 'Your friends can join by PIN and take a bot’s seat with its cards and buildings.')
            : L('Любой, кто знает PIN, может сесть вместо бота с его картами и постройками.', 'PIN білетін кез келген адам боттың орнына отыра алады.', 'Anyone with the PIN can take a bot’s seat with its cards and buildings.')}
      </p>
      <div className="label">{L('Кому видна партия в ленте', 'Ойын лентада кімге көрінеді', 'Who sees the game in the feed')}</div>
      <div className="seg" role="group">
        {policies().map(([v, label]) => (
          <button key={v} disabled={!editable} aria-pressed={(settings.listed ?? 'anyone') === v} onClick={() => set({ listed: v })}>
            {v === 'off' ? L('Только нам', 'Тек бізге', 'Only us') : label}
          </button>
        ))}
      </div>
      <p className="faint small">{L('Посмотреть по PIN может любой — лента только решает, кому игра попадётся на главной.', 'PIN арқылы кез келген адам көре алады — лента тек басты бетте кімге шығатынын шешеді.', 'Anyone with the PIN can watch; this only decides who finds the game on the home screen.')}</p>
      <button className="item" disabled={!editable} onClick={() => set({ freeTrade: !settings.freeTrade })}>
        <Icon name="trade" />
        <span className="grow">
          <span className="t">{L('Свободный обмен', 'Еркін айырбас', 'Free trading')}</span>
          <span className="s" style={{ display: 'block' }}>
            {settings.freeTrade
              ? L('Можно предложить «на что угодно», торговаться без карт на руке и присоединиться к чужому встречному', '«Кез келгенге» ұсынуға, қолда картасыз саудаласуға және басқаның қарсы ұсынысына қосылуға болады', 'Offer "for anything", bargain without holding the cards, and join another player\'s counteroffer')
              : L('Обычный обмен: в предложении всегда указаны обе стороны', 'Әдеттегі айырбас: ұсыныста екі жақ та көрсетіледі', 'Standard trading: every offer names both sides')}
          </span>
        </span>
        <span className={`switch ${settings.freeTrade ? 'on' : ''}`} aria-hidden />
      </button>
    </div>
  );
}
