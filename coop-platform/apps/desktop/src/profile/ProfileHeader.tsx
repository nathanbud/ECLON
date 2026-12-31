import { getFingerprints, getKyc, getMemberPrivacy, type Lookups, type Member } from '../api'
import { useEdit } from './editing'
import { useState, type ReactElement, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { displayName, memberNo, statusOf } from '../clients'
import { useMemberImage } from '../memberImage'
import { Avatar, Box, Chip, IconButton, Tooltip, Typography } from '@mui/material'
import { SIDE } from '../glass'
import { FiCamera, FiEdit2, FiEdit3, FiFlag, FiShield, FiUser, FiUserCheck } from 'react-icons/fi'
import { IoFingerPrint } from 'react-icons/io5'
import FingerprintDialog from '../FingerprintDialog'
import PrivacyNoticeDialog from '../PrivacyNoticeDialog'
import { useMe } from '../session'
import MemberPhotoDialog from '../MemberPhotoDialog'
import { MODERN_RADIUS, RADIUS } from '../theme'
import SignatureDialog from '../SignatureDialog'

const KYC_LABEL = { NONE: 'not started', INCOMPLETE: 'incomplete', EXPIRED: 'ID expired', REVIEW_DUE: 'review due', COMPLETE: 'complete' } as const

/** Side of the square photo in pixels: one and three-quarter inches (96 CSS pixels to the inch). */
export const PHOTO = 168

type Kind = 'success' | 'warning' | 'error' | 'info' | 'default'

/** A small outlined tag for the dark panel: light text, with the outline tinted by what it says. */
export const tag = (kind: Kind) => {
  const edge = kind === 'success' ? SIDE.ok : kind === 'warning' ? SIDE.warn : kind === 'error' ? SIDE.bad : SIDE.line
  const ink = kind === 'success' ? SIDE.ok : kind === 'warning' ? SIDE.warn : kind === 'error' ? SIDE.bad : SIDE.text
  return {
    height: 22, fontSize: 11, fontWeight: 500, color: ink, borderColor: edge, bgcolor: 'transparent',
    '& .MuiChip-icon': { fontSize: 13, ml: 0.75, mr: -0.25, color: 'inherit' },
    '& .MuiChip-label': { px: 0.9 },
    '&.MuiChip-clickable:hover': { bgcolor: SIDE.hover },
  } as const
}

const GROW = '240ms cubic-bezier(0.22, 1, 0.36, 1)'

/**
 * A record's tag as a round icon that opens to its words under the mouse or keyboard focus. The outline keeps the status colour while closed, and the words are its name for screen
 * readers. Kept on one line by its row, so opening one never moves it from under the mouse. Without `onClick` it only tells.
 */
function RecordTag({ icon, label, kind, onClick }: { icon: ReactElement; label: string; kind: Kind; onClick?: () => void }) {
  const open = '&:hover, &.Mui-focusVisible, &:focus-visible'
  return (
    <Chip
      variant="outlined" icon={icon} aria-label={label} tabIndex={0} {...(onClick ? { clickable: true, onClick } : { role: 'img' })}
      label={<span><span>{label}</span></span>}
      sx={{
        ...tag(kind), height: 28, minWidth: 28, borderRadius: '14px', transition: `background-color ${GROW}`,
        '& .MuiChip-icon': { fontSize: 15, width: 15, flexShrink: 0, mx: '5.5px', color: 'inherit' },
        '& .MuiChip-label': { p: 0, textOverflow: 'clip' },
        // the column grows from nothing to the words' own width, whatever they say
        '& .MuiChip-label > span': { display: 'grid', gridTemplateColumns: '0fr', opacity: 0, transition: `grid-template-columns ${GROW}, padding ${GROW}, opacity ${GROW}` },
        '& .MuiChip-label > span > span': { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
        // a short wait, so passing over the row does not set every tag moving
        [open]: { bgcolor: SIDE.hover, '& .MuiChip-label > span': { gridTemplateColumns: '1fr', opacity: 1, pr: 1, transitionDelay: '70ms' } },
        '&.Mui-focusVisible, &:focus-visible': { outline: `2px solid ${SIDE.selected}`, outlineOffset: 2 },
        '@media (prefers-reduced-motion: reduce)': { '& .MuiChip-label > span': { transition: 'opacity 160ms ease-out' } },
      }}
    />
  )
}

/** The dark column down the left of the profile. Its children (the section menu) go under the identity block. */
export function SideFrame({ children, label }: { children?: ReactNode; label: string }) {
  return (
    <Box component="aside" aria-label={label} sx={(t) => ({
      display: 'flex', flexDirection: 'column', minHeight: 0, overflowY: 'auto', overflowX: 'hidden', borderRadius: `${MODERN_RADIUS}px`, color: SIDE.text,
      backgroundColor: t.palette.mode !== 'dark' ? SIDE.bg : t.minimal ? SIDE.bgPlain : SIDE.bgDark,
      border: `1px solid ${t.palette.mode === 'dark' ? 'rgba(255,255,255,0.1)' : 'transparent'}`,
      boxShadow: t.palette.mode === 'dark' ? 'none' : '0 8px 24px rgba(20,50,35,0.16)',
      scrollbarWidth: 'thin', scrollbarColor: `${SIDE.line} transparent`,
    })}>
      {children}
    </Box>
  )
}

/**
 * The part of the dark column that scrolls on its own: the section menu. The photo, name and tags above it stay where they are. If the window is so short that even the
 * identity block does not fit, the whole column scrolls as before.
 */
export function SideScroll({ children }: { children: ReactNode }) {
  return (
    <Box sx={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', overflowX: 'hidden', scrollbarWidth: 'thin', scrollbarColor: `${SIDE.line} transparent` }}>
      {children}
    </Box>
  )
}

/** The square picture with a coloured frame. */
/** A photo's frame in the member's status colour; size is the photo's (the ring adds an even 7 px gap and its 1 px line around it). */
export function Ring({ color, children, size = PHOTO }: { color: string; children: ReactNode; size?: number }) {
  return (
    // the photo centred in the ring, so the gap is the same on all four sides (padding left it 5 px at the top and left and 9 px at the right and bottom)
    <Box sx={{ width: size + 16, height: size + 16, borderRadius: `${RADIUS}px`, border: `1px solid ${color}`, boxSizing: 'border-box', position: 'relative', mx: 'auto', display: 'grid', placeItems: 'center' }}>
      {children}
    </Box>
  )
}

/**
 * The member's identity, in the dark side panel: photo in a status-coloured ring (with the camera to change it in edit mode), the name, member number, and the tags for status,
 * alert, fingerprints and the privacy notice. The section menu is passed in as children.
 */
export function ProfileHeader({ m, lk, canPhoto = false, onNotice, children }: { m: Member; lk?: Lookups; canPhoto?: boolean; onNotice?: (msg: string) => void; children?: ReactNode }) {
  const { editing } = useEdit()
  const [photoOpen, setPhotoOpen] = useState(false)
  const [fingerOpen, setFingerOpen] = useState(false)
  const [noticeOpen, setNoticeOpen] = useState(false)
  const [signatureOpen, setSignatureOpen] = useState(false)
  const canEdit = useMe().canEdit
  const privacy = useQuery({ queryKey: ['member-privacy', m.id.branchCode, m.id.clientId], queryFn: () => getMemberPrivacy(m.id.branchCode, m.id.clientId), staleTime: 60_000, retry: false })
  const prints = useQuery({ queryKey: ['fingerprints', m.id], queryFn: () => getFingerprints(m.id.branchCode, m.id.clientId), staleTime: 60_000, retry: false })
  const kyc = useQuery({ queryKey: ['kyc', m.id.branchCode, m.id.clientId], queryFn: () => getKyc(m.id.branchCode, m.id.clientId), staleTime: 60_000, retry: false })
  const st = statusOf(m, lk)
  const photo = useMemberImage('photo', m.id)
  const signature = useMemberImage('signature', m.id)
  const ring = st.kind === 'success' ? SIDE.ok : st.kind === 'warning' ? SIDE.warn : SIDE.line
  return (
    <SideFrame label="Member">
      {noticeOpen && <PrivacyNoticeDialog branchCode={m.id.branchCode} clientId={m.id.clientId} name={displayName(m)} canRecord={canEdit} onClose={() => setNoticeOpen(false)} onDone={(msg) => { void privacy.refetch(); onNotice?.(msg) }} />}
      {fingerOpen && <FingerprintDialog id={m.id} name={displayName(m)} canManage={canPhoto} onClose={() => setFingerOpen(false)} onDone={(msg) => { void prints.refetch(); onNotice?.(msg) }} />}
      {signatureOpen && <SignatureDialog id={m.id} name={displayName(m)} current={signature} canCapture={canPhoto} onClose={() => setSignatureOpen(false)} onDone={(msg) => onNotice?.(msg)} />}
      {photoOpen && <MemberPhotoDialog id={m.id} name={displayName(m)} onClose={() => setPhotoOpen(false)} onDone={(msg) => onNotice?.(msg)} />}

      <Box sx={{ px: 2, pt: 2.5, pb: 1.5, textAlign: 'center', '&:hover .photo-edit, &:focus-within .photo-edit': { opacity: 1 } }}>
        <Ring color={ring}>
          <Avatar variant="square" src={photo ?? undefined} alt={`Photo of ${displayName(m)}`} sx={{ width: PHOTO, height: PHOTO, borderRadius: '2px', bgcolor: 'rgba(255,255,255,0.14)', color: SIDE.text }}><FiUser size={72} aria-hidden /></Avatar>
          {canPhoto && editing && (
            <Tooltip title="Take or upload a photo">
              <IconButton className="photo-edit" size="small" aria-label="Take or upload a photo" onClick={() => setPhotoOpen(true)}
                sx={{ position: 'absolute', right: -4, bottom: -4, width: 28, height: 28, bgcolor: 'background.paper', color: 'text.primary', border: 1, borderColor: 'divider', opacity: 0.9, transition: 'opacity .15s', '&:hover': { bgcolor: 'background.paper' } }}>
                <FiCamera size={14} />
              </IconButton>
            </Tooltip>
          )}
        </Ring>
        <Typography component="h2" sx={{ mt: 1.5, fontSize: 20, fontWeight: 600, letterSpacing: '-0.01em', lineHeight: 1.2, overflowWrap: 'anywhere' }}>{displayName(m)}</Typography>
        <Typography sx={{ mt: 0.25, fontVariantNumeric: 'tabular-nums', color: SIDE.muted }}>
          {memberNo(m.id)}{m.referenceId ? ` · Ref ${m.referenceId}` : ''}
        </Typography>
        {/* The member's records as icons that open to their words. Status and alert are on the right, beside the member type. */}
        <Box role="group" aria-label="Member records" sx={{ display: 'flex', gap: 0.5, mt: 1.25, justifyContent: 'center' }}>
          <RecordTag icon={<IoFingerPrint />} onClick={() => setFingerOpen(true)} kind={prints.data?.fingers.length ? 'success' : 'default'}
            label={prints.data?.fingers.length ? `Fingerprint · ${prints.data.fingers.length}/10` : 'Fingerprint'} />
          <RecordTag icon={<FiEdit3 />} onClick={() => setSignatureOpen(true)} kind={signature ? 'success' : 'default'} label={signature ? 'Signature · on file' : 'Signature'} />
          {kyc.data && (
            <RecordTag icon={<FiUserCheck />} kind={kyc.data.status === 'COMPLETE' ? 'success' : kyc.data.status === 'NONE' ? 'default' : 'warning'}
              label={kyc.data.status === 'COMPLETE' ? 'KYC complete' : `KYC · ${KYC_LABEL[kyc.data.status]}`} />
          )}
          <RecordTag icon={<FiShield />} onClick={() => setNoticeOpen(true)} kind={privacy.data?.upToDate ? 'success' : 'default'} label={privacy.data?.upToDate ? 'Privacy notice given' : 'Privacy notice'} />
        </Box>
        {/* Always in words: these change how the member is handled */}
        {(editing || m.dosriTag != null) && (
          <Box sx={{ display: 'flex', gap: 0.75, mt: 1, flexWrap: 'wrap', justifyContent: 'center' }}>
            {editing && <Chip size="small" variant="outlined" label="Editing" icon={<FiEdit2 />} sx={tag('default')} />}
            {m.dosriTag != null && (
              <Chip size="small" variant="outlined" icon={<FiFlag />} sx={tag('warning')} aria-label={`DOSRI: ${lk?.dosriTag?.[String(m.dosriTag)] ?? `code ${m.dosriTag}`}`}
                label={`DOSRI · ${lk?.dosriTag?.[String(m.dosriTag)] ?? `code ${m.dosriTag}`}`} />
            )}
          </Box>
        )}
      </Box>
      <SideScroll>{children}</SideScroll>
    </SideFrame>
  )
}
