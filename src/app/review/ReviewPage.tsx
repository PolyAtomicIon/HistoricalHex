// Полный разбор после сторис: советы картинками, чек-лист, партии одной строкой, файл для ИИ-чата.
// Цифры — только в свёрнутом блоке «Для любителей цифр».

import { useEffect, useRef, useState } from 'react';
import { conn, useConn } from '../../client/conn';
import { L } from '../../i18n/l';
import type { ReviewData, ReviewGame, ReviewGameRow } from '../../review/types';
import { getLang } from '../learn/lang';
import { eraCoverMd } from '../era';
import { Icon } from '../icons';
import { EraPic, HexStrip, PointsHex, TipArt } from './Art';
import { fmtWhen, gamesWord, placeText, strengthText, tipText, whyText, winsWord } from './text';

const CHECK_KEY = 'hh.review.check';

function loadChecks(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(CHECK_KEY) || '{}');
  } catch {
    return {};
  }
}

export function ReviewPage({ data, ids, period, onBack, onStories, onGame }: { data: ReviewData; ids: string[]; period?: string; onBack: () => void; onStories: () => void; onGame: (g: ReviewGame) => void }) {
  const s = data.summary;
  const all: ReviewGameRow[] = [...data.games, ...data.short].sort((a, b) => b.finishedAt - a.finishedAt);
  const era = all[0]?.era ?? 'genghis';
  const nums = data.games.flatMap((g) => g.setupNumbers ?? []).filter((n) => ![5, 6, 8, 9].includes(n));
  const [checks, setChecks] = useState(loadChecks);
  const toggle = (k: string) =>
    setChecks((c) => {
      const n = { ...c, [k]: !c[k] };
      try {
        localStorage.setItem(CHECK_KEY, JSON.stringify(n));
      } catch {
        /* приватный режим */
      }
      return n;
    });
  const tips = s.tips.map((c) => ({ c, ...tipText(c, s) }));
  const byId = new Map(data.games.map((g) => [g.id, g]));

  return (
    <div className="rv-page">
      <header className="rv-hero" style={{ backgroundImage: `url(${eraCoverMd(era)})` }}>
        <span className="rv-hero-shade" aria-hidden />
        <button className="rv-back" onClick={onBack} aria-label={L('Назад', 'Артқа', 'Back')}>
          <Icon name="next" size={20} style={{ transform: 'scaleX(-1)' }} />
        </button>
        <div className="rv-hero-in">
          <span className="rv-lbl">{period ?? L('Разбор партий', 'Ойындарды талдау', 'Game review')}</span>
          <h1 className="display">{tips[0]?.title ?? L('Так держать', 'Осылай жалғастыр', 'Keep it up')}</h1>
          <p>
            {gamesWord(s.n)} · {winsWord(s.wins)}
          </p>
          <button className="btn primary" onClick={onStories}>
            <Icon name="play" size={18} /> {L('Смотреть сторис', 'Сторис көру', 'Watch stories')}
          </button>
        </div>
      </header>

      <section className="rv-sec">
        <HexStrip rows={[...all].reverse()} size={20} />
        <p className="rv-cap">{L('Золотые гексы — победы.', 'Алтын гекстер — жеңістер.', 'Golden hexes are wins.')}</p>
        {s.strengths.map((c) => (
          <div key={c} className="rv-strength">
            <Icon name="crown" size={20} />
            {strengthText(c)}
          </div>
        ))}
      </section>

      <AskAi ids={ids} hasFull={data.games.length > 0} />

      <section className="rv-sec">
        <span className="rv-lbl">{tips.length > 1 ? L('Советы', 'Кеңестер', 'Tips') : L('Совет', 'Кеңес', 'Tip')}</span>
        {tips.map((t) => (
          <article key={t.c} className="rv-card">
            <h2 className="display">{t.title}</h2>
            <TipArt code={t.c} era={era} numbers={nums} />
            <p>{t.text}</p>
          </article>
        ))}
      </section>

      <section className="rv-sec">
        <span className="rv-lbl">{L('Перед следующей партией', 'Келесі ойын алдында', 'Before your next game')}</span>
        <ul className="rv-check">
          {tips.map((t) => (
            <li key={t.c}>
              <button className={checks[t.rule] ? 'on' : ''} onClick={() => toggle(t.rule)} aria-pressed={!!checks[t.rule]}>
                <i />
                {t.rule}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="rv-sec">
        <span className="rv-lbl">{L('Партии', 'Ойындар', 'Games')}</span>
        <div className="rv-games">
          {all.map((r) => (
            <GameCard key={r.id} row={r} game={byId.get(r.id)} onOpen={onGame} />
          ))}
        </div>
      </section>


      <details className="rv-geek">
        <summary>{L('Для любителей цифр', 'Сан сүйетіндерге', 'For number lovers')}</summary>
        <table>
          <tbody>
            {geekRows(data).map(([k, v]) => (
              <tr key={k}>
                <td>{k}</td>
                <td>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

export function GameCard({ row, game, onOpen, picked, onPick }: { row: ReviewGameRow; game?: ReviewGame; onOpen?: (g: ReviewGame) => void; picked?: boolean; onPick?: () => void }) {
  const when = fmtWhen(row.finishedAt);
  const line = game ? whyText(game.why[0] ?? (game.won ? 'win' : 'close'), game) : placeText(row.place);
  const second = game?.why[1] && !game.won ? whyText(game.why[1], game) : !game && !row.full ? L('Подробного лога нет, только итог', 'Толық журнал жоқ, тек нәтиже', 'No detailed log, result only') : undefined;
  const click = onPick ?? (game && onOpen ? () => onOpen(game) : undefined);
  return (
    <button className={`rv-game ${row.won ? 'won' : ''} ${picked ? 'picked' : ''}`} onClick={click} disabled={!click} aria-pressed={onPick ? !!picked : undefined}>
      <EraPic era={row.era} place={row.place} />
      <span className="rv-game-tx">
        <small>
          {when} · {row.opponents.map((o) => o.name).join(', ')}
          {row.opponents.some((o) => o.bot === 'hard') ? ` · ${L('сложные', 'қиын', 'hard')}` : ''}
        </small>
        <b>{line}</b>
        {second && <small>{second}</small>}
        <PointsHex vp={row.vp} top={row.top} won={row.won} />
      </span>
      {onPick && <i className="rv-pick" aria-hidden />}
    </button>
  );
}

/** Файл для ИИ-чата: промпт тренера + таблица + лог. */
export function AskAi({ ids, hasFull }: { ids: string[]; hasFull: boolean }) {
  const { reviewFile, status } = useConn();
  const key = ids.join(',');
  // MD готовим заранее: «Поделиться» на iPhone работает только сразу по нажатию, без ожидания сети
  const [md, setMd] = useState<File | null>(null);
  const mdText = useRef('');
  const csvWanted = useRef(0);
  const [csvBusy, setCsvBusy] = useState(false);
  const [hint, setHint] = useState('');
  useEffect(() => {
    setMd(null);
    if (!hasFull || status !== 'online') return;
    conn.send({ t: 'reviewExport', ids, format: 'md', lang: getLang() });
  }, [key, hasFull, status]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!reviewFile) return;
    if (reviewFile.format === 'md') {
      mdText.current = reviewFile.text;
      setMd(new File([reviewFile.text], reviewFile.name, { type: 'text/markdown' }));
    }
    else if (csvWanted.current && reviewFile.key >= csvWanted.current) {
      csvWanted.current = 0;
      setCsvBusy(false);
      download(new File([reviewFile.text], reviewFile.name, { type: 'text/csv' }));
    }
  }, [reviewFile]);
  if (!hasFull) return null;

  // Телефон с «Поделиться» файлами: только так файл попадает в приложение ChatGPT или Claude уже прикреплённым.
  // Ссылка открывает чат лишь с текстом — прикрепить файл по ссылке нельзя ни там, ни там.
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  const phone = typeof nav.canShare === 'function' && matchMedia('(pointer: coarse)').matches;
  const canShare = phone && (!md || !!nav.canShare?.({ files: [md] }));
  const ask = L(
    'Разбери мои партии HistoricalHex по приложенному файлу: в нём задание, таблица партий и лог ходов.',
    'Қоса берілген файл бойынша HistoricalHex ойындарымды талда: онда тапсырма, ойындар кестесі және жүрістер журналы бар.',
    'Review my HistoricalHex games from the attached file: it has the task, a games table and the move log.',
  );
  // Компьютер: файл скачивается и копируется целиком; в чате Cmd+V — длинная вставка сама становится файлом
  const openChat = (bot: 'chatgpt' | 'claude') => {
    if (!md) return;
    download(md);
    let copied = false;
    try {
      void navigator.clipboard.writeText(`${ask}\n\n${mdText.current}`).catch(() =>
        setHint(L('Файл скачан. В чате прикрепи его и отправь.', 'Файл жүктелді. Чатта оны тіркеп, жібер.', 'File downloaded. Attach it in the chat and send.')),
      );
      copied = true;
    } catch {
      /* буфер недоступен */
    }
    const url = bot === 'chatgpt' ? 'https://chatgpt.com/' : 'https://claude.ai/new';
    window.open(copied ? url : `${url}?q=${encodeURIComponent(ask)}`, '_blank', 'noopener');
    setHint(
      copied
        ? L('Всё скопировано: в чате нажми Cmd+V (Ctrl+V) — разбор прикрепится файлом, и отправь.', 'Бәрі көшірілді: чатта Cmd+V (Ctrl+V) бас — талдау файл болып тіркеледі, жібер.', 'Everything is copied: press Cmd+V (Ctrl+V) in the chat, it attaches as a file, then send.')
        : L('Файл скачан. В чате прикрепи его — вопрос уже вписан.', 'Файл жүктелді. Чатта оны тірке — сұрақ жазылып тұр.', 'File downloaded. Attach it in the chat; the question is already typed.'),
    );
  };
  const share = async () => {
    if (!md) return;
    try {
      await navigator.share({ files: [md], text: ask });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') download(md);
    }
  };
  const wait = L('Готовим файл…', 'Файл дайындалуда…', 'Preparing the file…');

  return (
    <section className="rv-sec rv-ai">
      <span className="rv-lbl">{L('Разобрать с ИИ', 'ЖИ-мен талдау', 'Review with AI')}</span>
      <p>
        {L(
          'ChatGPT или Claude разберут каждую партию подробно. В файле уже есть все ходы и готовое задание для ИИ.',
          'ChatGPT не Claude әр ойынды толық талдайды. Файлда барлық жүріс пен ЖИ-ге дайын тапсырма бар.',
          'ChatGPT or Claude will go through every game in detail. The file already has every move and a ready task for the AI.',
        )}
      </p>
      {ids.length > 5 && <p className="rv-cap">{L('Много партий — файл большой, подойдёт не каждому чату.', 'Ойын көп — файл үлкен, кез келген чатқа сыймайды.', 'Many games make a big file that not every chat accepts.')}</p>}
      {canShare ? (
        <>
          <button className="btn primary big wide" onClick={share} disabled={!md}>
            <Icon name="next" size={20} /> {md ? L('Отправить в ChatGPT или Claude', 'ChatGPT не Claude-қа жіберу', 'Send to ChatGPT or Claude') : wait}
          </button>
          <p className="rv-cap">{L('В списке выбери ChatGPT или Claude — файл прикрепится сам, вопрос уже вписан.', 'Тізімнен ChatGPT не Claude таңда — файл өзі тіркеледі, сұрақ жазылып тұр.', 'Pick ChatGPT or Claude in the list: the file attaches by itself and the question is already typed.')}</p>
        </>
      ) : (
        <div className="rv-row2">
          <button className="btn primary wide" onClick={() => openChat('chatgpt')} disabled={!md}>
            {md ? 'ChatGPT' : wait}
          </button>
          <button className="btn primary wide" onClick={() => openChat('claude')} disabled={!md}>
            {md ? 'Claude' : wait}
          </button>
        </div>
      )}
      {hint && <p className="rv-cap">{hint}</p>}
      <div className="rv-row2">
        <button className="btn ghost wide" onClick={() => md && download(md)} disabled={!md}>
          <Icon name="down" size={18} /> {L('Скачать .md', '.md жүктеу', 'Download .md')}
        </button>
        <button
          className="btn ghost wide"
          disabled={csvBusy}
          onClick={() => {
            csvWanted.current = Date.now() - 1;
            setCsvBusy(true);
            conn.send({ t: 'reviewExport', ids, format: 'csv', lang: getLang() });
          }}
        >
          {csvBusy ? wait : L('Таблица CSV', 'CSV кестесі', 'CSV table')}
        </button>
      </div>
    </section>
  );
}

function download(file: File): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function geekRows(d: ReviewData): [string, string][] {
  const s = d.summary;
  const pct = (x?: number) => (x === undefined ? '—' : `${Math.round(x * 100)}%`);
  const rows: [string, string | number | undefined][] = [
    [L('Партий / побед', 'Ойын / жеңіс', 'Games / wins'), `${s.n} / ${s.wins}`],
    [L('Против сложных ботов', 'Қиын боттарға қарсы', 'Against hard bots'), `${s.hardWins} / ${s.hardN}`],
    [L('Точек на старте / у лучших мест', 'Бастаудағы нүкте / ең жақсы орын', 'Start pips / best spots'), s.avgPips !== undefined ? `${s.avgPips} / ${s.avgBest}` : '—'],
    [L('Доход от дохода лучшего соперника', 'Ең мықты қарсылас табысынан', 'Income vs top opponent'), pct(s.prodShare)],
    [L('Партий без города', 'Қаласыз ойын', 'Games without a city'), `${s.noCity} / ${s.full}`],
    [L('Городов в победах / поражениях', 'Жеңіс / жеңілістегі қала', 'Cities in wins / losses'), `${s.winCities ?? '—'} / ${s.lossCities ?? '—'}`],
    [L('Дорог / поселений / городов', 'Жол / қоныс / қала', 'Roads / settlements / cities'), `${s.roads} / ${s.setts} / ${s.cities}`],
    [L('Предложений обмена / сделок', 'Айырбас ұсынысы / мәміле', 'Trade offers / deals'), `${s.offers} / ${s.trades}`],
    [L('Обменов в гавани / в банке 4:1', 'Айлақта / банкте 4:1', 'Harbor / bank 4:1 trades'), `${s.bankPort} / ${s.bank4}`],
    [L('Сброшено на семёрке', 'Жетіде тасталды', 'Discarded on 7'), s.discards],
    [L('Украли у тебя', 'Сенен ұрланды', 'Stolen from you'), s.stolen],
    [L('Самая длинная дорога / войско', 'Ең ұзын жол / әскер', 'Longest road / army'), `${s.longestRoad} / ${s.largestArmy}`],
    [L('Очков к 10-му кругу', '10-айналымдағы ұпай', 'Points by round 10'), s.vpAt10],
  ];
  return rows.map(([k, v]) => [k, v === undefined ? '—' : String(v)]);
}
