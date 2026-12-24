import { useEffect, useMemo, useRef, useState } from 'react';
import { Award, Check, ChevronDown, Loader2, Search, Send, Swords, Trophy, X } from 'lucide-react';
import { api } from '../api';
import { errorText } from '../errors';
import { useApp } from '../store';
import { useI18n } from '../i18n';
import { AchMedal, Avatar, Empty, Loader } from './Bits';
import Modal from './Modal';

const FRIEND_LIMIT = 40;
function norm(s: any): string {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function challengeErrorText(e: any, t: (key: string, vars?: Record<string, string | number>) => string): string {
  const code = String(e?.code || '');
  const raw = String(e?.message || '');
  const both = `${code} ${raw}`;
  if (code === 'challenge_exists' || /already have an open challenge/i.test(both)) return t('challenges.errDuplicate');
  if (code === 'not_friends' || /not your friend/i.test(both)) return t('challenges.errNotFriend');
  if (code === 'cloud_unlinked' || /cloud account not linked/i.test(both)) return t('challenges.errCloud');
  if (code === 'challenge_not_found') return t('challenges.errNotFound');
  if (code === 'challenge_closed' || /no longer open/i.test(both)) return t('challenges.errClosed');
  if (code === 'trophy_not_earned' || /trophy is not unlocked/i.test(both)) return t('challenges.errTrophyNotEarned');
  if (code === 'trophy_private' || /details are private/i.test(both)) return t('challenges.errTrophyPrivate');
  if (code === 'trophy_unavailable' || /could not verify achievements/i.test(both)) return t('challenges.errTrophyUnavailable');
  if (code === 'verify_unavailable' || /verification is unavailable/i.test(both)) return t('challenges.errVerifyUnavailable');
  if (code === 'screenshot_too_large' || /screenshot too large/i.test(both)) return t('challenges.errShotLarge');
  if (/friend not found|friend_not_found/i.test(both)) return t('challenges.errNoFriend');
  return errorText(e, t, 'common.error');
}

export default function ChallengeModal({ game, achievements, defaultFriend, defaultTarget, onClose }: {
  game: any;
  achievements: any[];
  defaultFriend?: any;
  defaultTarget?: { targetType: 'platinum' | 'achievement'; targetApiname?: string | null };
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const { toast } = useApp();
  const [friends, setFriends] = useState<any[]>([]);
  const [loadingFriends, setLoadingFriends] = useState(true);
  const [friendsErr, setFriendsErr] = useState<string | null>(null);
  const [friendId, setFriendId] = useState<string>(defaultFriend?.steamid ? String(defaultFriend.steamid) : '');
  const [friendQ, setFriendQ] = useState('');
  const [friendOpen, setFriendOpen] = useState(false);
  const friendComboRef = useRef<HTMLDivElement>(null);
  const friendSearchRef = useRef<HTMLInputElement>(null);
  const [targetType, setTargetType] = useState<'platinum' | 'achievement'>(defaultTarget?.targetType === 'achievement' && achievements.length ? 'achievement' : 'platinum');
  const [achId, setAchId] = useState<string>(defaultTarget?.targetApiname || '');
  const [achQ, setAchQ] = useState('');
  const [message, setMessage] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoadingFriends(true);
    api('/api/friends').then((res) => {
      if (!alive) return;
      setFriends(Array.isArray(res?.friends) ? res.friends : []);
      setFriendsErr(null);
    }).catch((e) => { if (alive) setFriendsErr(errorText(e, t, 'common.error')); })
      .finally(() => { if (alive) setLoadingFriends(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      // Close the friend dropdown first; only a second Escape closes the modal.
      if (friendOpen) { setFriendOpen(false); return; }
      onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, friendOpen]);

  useEffect(() => {
    if (!friendOpen) return;
    const focusTimer = window.setTimeout(() => friendSearchRef.current?.focus(), 20);
    function onDown(e: MouseEvent) {
      if (friendComboRef.current && !friendComboRef.current.contains(e.target as Node)) setFriendOpen(false);
    }
    document.addEventListener('mousedown', onDown);
    return () => { window.clearTimeout(focusTimer); document.removeEventListener('mousedown', onDown); };
  }, [friendOpen]);

  // Friends are shown alphabetically (locale-aware, accent/case-insensitive) and only the first
  // FRIEND_LIMIT matches are rendered at a time; the search box filters the rest.
  const sortedFriends = useMemo(() => [...friends].sort((a: any, b: any) =>
    String(a.personaName || '').localeCompare(String(b.personaName || ''), locale || undefined, { sensitivity: 'base', numeric: true })
  ), [friends, locale]);
  const friendMatches = useMemo(() => {
    const q = norm(friendQ.trim());
    return q ? sortedFriends.filter((f: any) => norm(f.personaName).includes(q)) : sortedFriends;
  }, [sortedFriends, friendQ]);
  const visibleFriends = friendMatches.slice(0, FRIEND_LIMIT);
  const selectedFriend = friends.find((f: any) => String(f.steamid) === String(friendId)) || null;
  function pickFriend(f: any) {
    setFriendId(String(f.steamid));
    setFriendOpen(false);
    setFriendQ('');
  }

  const filteredAch = useMemo(() => {
    const q = achQ.trim().toLowerCase();
    const list = achievements.filter((a) => !q || String(a.name || '').toLowerCase().includes(q) || String(a.description || '').toLowerCase().includes(q));
    // Locked achievements first (more interesting to challenge), then by rarity.
    return [...list].sort((a, b) => Number(a.unlocked) - Number(b.unlocked) || (b.globalPercent ?? 0) - (a.globalPercent ?? 0));
  }, [achievements, achQ]);

  useEffect(() => {
    if (!achId && filteredAch.length) setAchId(String(filteredAch[0].apiname));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetType, filteredAch.length]);

  const selectedAch = achievements.find((a) => String(a.apiname) === String(achId)) || null;
  const noAchievements = achievements.length === 0;
  const canSubmit = !!friendId && !noAchievements && (targetType === 'platinum' || !!selectedAch) && !sending;

  async function submit() {
    if (!canSubmit) return;
    setSending(true);
    setErr(null);
    try {
      const target = targetType === 'platinum'
        ? { targetType: 'platinum', targetName: t('challenges.platinumName'), targetApiname: null, targetIcon: null, targetDescription: '', targetGlobalPercent: null }
        : {
            targetType: 'achievement', targetName: selectedAch?.name || '', targetApiname: selectedAch?.apiname || null,
            targetIcon: selectedAch?.iconUrl || null, targetDescription: selectedAch?.description || '',
            targetGlobalPercent: selectedAch?.globalPercent ?? null,
          };
      await api('/api/challenges', {
        method: 'POST',
        body: {
          toSteamid: friendId, appid: game.appid, gameName: game.name,
          gameCover: game.coverImage || null, gameHeader: game.headerImage || null, gameIcon: game.iconUrl || null,
          ...target, message: message.trim(),
        },
      });
      toast(t('challenges.sentToast'), 'ok');
      window.dispatchEvent(new CustomEvent('guire:challenges-refresh'));
      onClose();
    } catch (e: any) {
      setErr(challengeErrorText(e, t));
    } finally { setSending(false); }
  }

  return (
    <Modal className="challenge-modal" labelledBy="challenge-title" onClose={sending ? undefined : onClose} closeOnOverlay={!sending} closeOnEscape={!sending}>
        <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label={t('common.close')}><X size={17} /></button>
        <div className="kicker gold"><Swords size={11} /> {t('challenges.modalKicker')}</div>
        <h2 id="challenge-title" className="modal-title">{t('challenges.modalTitle')}</h2>
        <p className="modal-lead">{t('challenges.modalLead', { game: game.name })}</p>

        {loadingFriends ? (
          <div className="ch-loading"><Loader text={t('common.loading')} /></div>
        ) : friendsErr ? (
          <div className="alert err" role="alert" style={{ marginTop: 14 }}>{friendsErr}</div>
        ) : friends.length === 0 ? (
          <div style={{ marginTop: 8 }}><Empty icon={<Swords size={20} />} title={t('challenges.noFriendsTitle')} text={t('challenges.noFriendsText')} /></div>
        ) : noAchievements ? (
          <div style={{ marginTop: 8 }}><Empty icon={<Trophy size={20} />} title={t('challenges.noAchievementsTitle')} text={t('challenges.noAchievementsText')} /></div>
        ) : (
          <div className="ch-form">
            <label className="ch-label" htmlFor="ch-friend-btn">{t('challenges.friendLabel')}</label>
            <div className={`ch-combo ${friendOpen ? 'open' : ''}`} ref={friendComboRef}>
              <button
                type="button" id="ch-friend-btn" className="ch-select ch-combo-btn"
                aria-haspopup="listbox" aria-expanded={friendOpen}
                onClick={() => { setFriendOpen((v) => !v); setFriendQ(''); }}
              >
                <span className={selectedFriend ? '' : 'ch-combo-ph'}>{selectedFriend ? selectedFriend.personaName : t('challenges.friendPlaceholder')}</span>
                <ChevronDown size={14} aria-hidden="true" />
              </button>
              {friendOpen && (
                <div className="ch-combo-pop">
                  <div className="ch-ach-search ch-friend-search">
                    <Search size={13} />
                    <input
                      ref={friendSearchRef} value={friendQ}
                      onChange={(e) => setFriendQ(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter' && visibleFriends.length) { e.preventDefault(); pickFriend(visibleFriends[0]); } }}
                      placeholder={t('challenges.searchFriend')}
                      aria-label={t('challenges.searchFriend')}
                      autoComplete="off" spellCheck={false}
                    />
                    {friendQ && (
                      <button type="button" className="icon-clear" onClick={() => { setFriendQ(''); friendSearchRef.current?.focus(); }} aria-label={t('common.clearSearch')}>
                        <X size={12} />
                      </button>
                    )}
                  </div>
                  {visibleFriends.length === 0 ? (
                    <div className="inline-empty small ch-friend-empty">{t('challenges.noFriendMatch', { q: friendQ.trim() })}</div>
                  ) : (
                    <div className="ch-ach-list ch-friend-list" role="listbox" aria-label={t('challenges.friendLabel')}>
                      {visibleFriends.map((f: any) => (
                        <button
                          type="button" key={f.steamid} role="option"
                          aria-selected={String(f.steamid) === String(friendId)}
                          className={`ch-ach-opt ch-friend-opt ${String(f.steamid) === String(friendId) ? 'on' : ''}`}
                          onClick={() => pickFriend(f)}
                        >
                          <Avatar name={f.personaName || '?'} url={f.avatarUrl} size={24} />
                          <span className="ch-friend-name">{f.personaName}</span>
                          {String(f.steamid) === String(friendId) && <Check size={12} aria-hidden="true" />}
                        </button>
                      ))}
                    </div>
                  )}
                  {friendMatches.length > visibleFriends.length && (
                    <div className="ch-friend-more">{t('challenges.friendListMore', { shown: visibleFriends.length, total: friendMatches.length })}</div>
                  )}
                </div>
              )}
            </div>

            <div className="ch-label" id="ch-target-label">{t('challenges.targetLabel')}</div>
            <div className="ch-target-tabs" role="group" aria-labelledby="ch-target-label">
              <button type="button" aria-pressed={targetType === 'platinum'} className={targetType === 'platinum' ? 'on' : ''} onClick={() => setTargetType('platinum')}>
                <Trophy size={13} aria-hidden="true" /> {t('challenges.targetPlatinum')}
              </button>
              <button type="button" aria-pressed={targetType === 'achievement'} className={targetType === 'achievement' ? 'on' : ''} onClick={() => setTargetType('achievement')}>
                <Award size={13} aria-hidden="true" /> {t('challenges.targetAchievement')}
              </button>
            </div>

            {targetType === 'platinum' ? (
              <div className="ch-platinum-box">
                <span className="ch-plat-icon"><Trophy size={20} /></span>
                <div>
                  <b>{t('challenges.platinumName')}</b>
                  <span>{t('challenges.platinumHint')}</span>
                </div>
              </div>
            ) : (
              <>
                <div className="ch-ach-search">
                  <Search size={13} />
                  <input value={achQ} onChange={(e) => setAchQ(e.target.value)} placeholder={t('challenges.searchAchievement')} aria-label={t('challenges.searchAchievement')} />
                </div>
                {filteredAch.length === 0 ? (
                  <div className="inline-empty">{t('challenges.noAchMatch')}</div>
                ) : (
                  <div className="ch-ach-list" role="listbox" aria-label={t('challenges.targetLabel')}>
                    {filteredAch.map((a: any) => (
                      <button
                        type="button"
                        key={a.apiname}
                        role="option"
                        aria-selected={String(a.apiname) === String(achId)}
                        className={`ch-ach-opt ${String(a.apiname) === String(achId) ? 'on' : ''}`}
                        onClick={() => setAchId(String(a.apiname))}
                      >
                        <AchMedal iconUrl={a.unlocked ? (a.iconUrl || null) : (a.hidden ? null : (a.iconGrayUrl || a.iconUrl || null))} percent={a.globalPercent} unlocked={!!a.unlocked} size={30} />
                        <span className="ch-ach-info">
                          <b>{a.unlocked ? a.name : (a.hidden ? t('detail.hiddenAchievementName') : a.name)}</b>
                          <small>{a.description || t('common.noDescription')}</small>
                        </span>
                        {a.unlocked && <span className="ch-ach-have"><Check size={11} /> {t('challenges.youHaveIt')}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}

            <label className="ch-label" htmlFor="ch-msg">{t('challenges.messageLabel')}</label>
            <textarea id="ch-msg" className="ch-textarea" rows={3} maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={t('challenges.messagePlaceholder')} />
            {err && <div className="alert err" role="alert" style={{ marginTop: 10 }}>{err}</div>}
            <div className="panel-actions ch-modal-actions">
              <button type="button" className="btn btn-accent" disabled={!canSubmit} onClick={submit}>
                {sending ? <Loader2 size={14} className="spin" /> : <Send size={13} />} {sending ? t('challenges.sending') : t('challenges.send')}
              </button>
              <button type="button" className="btn btn-ghost" onClick={onClose}>{t('common.close')}</button>
            </div>
          </div>
        )}
    </Modal>
  );
}
