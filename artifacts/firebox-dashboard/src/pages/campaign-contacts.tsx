import { useEffect, useState } from 'react';
import { useParams, Link } from 'wouter';
import { useGetCampaign, useListCampaignContacts } from '@workspace/api-client-react';
import { Skeleton } from '@/components/ui/skeleton';
import { motion } from 'framer-motion';
import { ArrowLeft, Users, Phone, User, Copy, Download, Lock, ExternalLink, Bell, Save, Mail } from 'lucide-react';
import { format } from 'date-fns';
import { useToast } from '@/hooks/use-toast';

function statClass(status: string) {
  if (status === 'active') return 'bg-primary/10 text-primary border-primary/20';
  if (status === 'completed') return 'bg-green-500/10 text-green-400 border-green-500/20';
  return 'bg-secondary text-muted-foreground border-border';
}

export default function CampaignContacts() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();

  const { data: campaign, isLoading: loadingCampaign } = useGetCampaign(id!);
  const { data: contacts, isLoading: loadingContacts } = useListCampaignContacts(id!);
  const [nextVcfUrl, setNextVcfUrl] = useState('');
  const [savingNextLink, setSavingNextLink] = useState(false);
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [sendingVcfEmail, setSendingVcfEmail] = useState(false);
  const [vcfEmailSentAt, setVcfEmailSentAt] = useState<string | null>(null);

  useEffect(() => {
    if (campaign) {
      setNextVcfUrl((campaign as any).nextVcfUrl ?? '');
      setVcfEmailSentAt((campaign as any).vcfEmailSentAt ?? null);
    }
  }, [campaign]);

  useEffect(() => {
    if (!campaign || !('Notification' in window) || Notification.permission !== 'granted') return;
    if (localStorage.getItem(`firebox-campaign-alert-${campaign.id}`) !== 'on') return;
    setNotificationsEnabled(true);
    let previousCount = campaign.contactsCollected;
    const timer = window.setInterval(async () => {
      try {
        const response = await fetch(`/api/campaigns/${campaign.id}`, { credentials: 'include' });
        if (!response.ok) return;
        const latest = await response.json();
        if (previousCount < latest.targetContacts && latest.contactsCollected >= latest.targetContacts) {
          new Notification('VCF campaign complete', { body: `${latest.title} has reached its contact target.` });
        }
        previousCount = latest.contactsCollected;
      } catch {
        // A later interval will retry if the network is temporarily unavailable.
      }
    }, 15000);
    return () => window.clearInterval(timer);
  }, [campaign?.id, campaign?.contactsCollected, campaign?.targetContacts, notificationsEnabled]);

  const saveNextVcfUrl = async () => {
    setSavingNextLink(true);
    try {
      const response = await fetch(`/api/campaigns/${id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nextVcfUrl: nextVcfUrl.trim() || null }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error ?? 'Could not save this link.');
      setNextVcfUrl(result.nextVcfUrl ?? '');
      toast({ title: 'Next VCF link saved', description: 'The Join next VCF button will appear on this campaign’s completed page.' });
    } catch (error) {
      toast({ title: 'Could not save next link', description: error instanceof Error ? error.message : 'Please try again.', variant: 'destructive' });
    } finally {
      setSavingNextLink(false);
    }
  };

  const enableCompletionNotifications = async () => {
    if (!('Notification' in window)) {
      toast({ title: 'Browser notifications are not supported on this device.', variant: 'destructive' });
      return;
    }
    const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
    if (permission !== 'granted') {
      toast({ title: 'Notifications were not enabled', description: 'Allow notifications for this site in your browser settings.', variant: 'destructive' });
      return;
    }
    localStorage.setItem(`firebox-campaign-alert-${campaign?.id}`, 'on');
    setNotificationsEnabled(true);
    toast({ title: 'Completion alerts enabled', description: 'Keep Firebox open to receive the alert when this campaign fills.' });
  };

  const isLoading = loadingCampaign || loadingContacts;

  const handleCopyPhone = async (phone: string) => {
    try {
      await navigator.clipboard.writeText(phone);
      toast({ title: 'Phone number copied!' });
    } catch {
      toast({ title: 'Failed to copy', variant: 'destructive' });
    }
  };

  const getVcfFile = async () => {
    const response = await fetch(`/api/campaigns/${id}/vcf`);
    if (!response.ok) throw new Error('Could not prepare the contacts file. Please try again.');
    const blob = await response.blob();
    return new File([blob], `${campaign?.title ?? 'contacts'}.vcf`, { type: 'text/vcard' });
  };

  const downloadVcf = async (forWhatsAppDocument = false) => {
    try {
      const file = await getVcfFile();
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast({
        title: forWhatsAppDocument ? 'VCF ready to attach in WhatsApp' : 'Contacts file downloaded',
        description: forWhatsAppDocument
          ? 'In WhatsApp tap the paperclip → Document → Browse → Downloads, then select this .vcf file.'
          : 'Open the .vcf file to import the contacts into your address book.',
      });
    } catch (error) {
      toast({ title: 'Download failed', description: error instanceof Error ? error.message : 'Please try again.', variant: 'destructive' });
    }
  };

  const handleDownloadVcf = () => downloadVcf();
  const handleDownloadForWhatsApp = () => downloadVcf(true);

  const emailVcfToParticipants = async () => {
    setSendingVcfEmail(true);
    try {
      const response = await fetch(`/api/campaigns/${id}/email-vcf`, {
        method: 'POST',
        credentials: 'include',
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error ?? 'Could not email the VCF. Please try again.');
      setVcfEmailSentAt(result.sentAt ?? new Date().toISOString());
      toast({
        title: 'VCF emailed to participants',
        description: `Sent to ${result.sentCount} unique email address${result.sentCount === 1 ? '' : 'es'}.`,
      });
    } catch (error) {
      toast({
        title: 'Could not email the VCF',
        description: error instanceof Error ? error.message : 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setSendingVcfEmail(false);
    }
  };

  const handleExportCsv = () => {
    if (!contacts || contacts.length === 0) return;
    const rows = [
      ['Name', 'Phone', 'Email', 'Submitted At'],
      ...contacts.map(c => [
        c.name,
        c.phone,
        c.email ?? '',
        c.submittedAt ? format(new Date(c.submittedAt), 'yyyy-MM-dd HH:mm:ss') : '',
      ]),
    ];
    const csv = rows.map(r => r.map(v => `"${v}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${campaign?.title ?? 'contacts'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const percent = campaign
    ? Math.min(100, Math.round((campaign.contactsCollected / campaign.targetContacts) * 100))
    : 0;

  const isCompleted = campaign ? campaign.contactsCollected >= campaign.targetContacts : false;
  const participantEmailCount = new Set((contacts ?? [])
    .map(contact => contact.email?.trim().toLowerCase())
    .filter((email): email is string => Boolean(email))).size;

  return (
    <div className="space-y-8 pb-10">
      {/* Back + header */}
      <div>
        <Link
          href="/campaigns"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors mb-5"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to campaigns
        </Link>

        {loadingCampaign ? (
          <div className="space-y-3">
            <Skeleton className="h-9 w-64 bg-card" />
            <Skeleton className="h-4 w-40 bg-card" />
          </div>
        ) : campaign ? (
          <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-3 mb-1">
                <h1 className="text-3xl font-extrabold tracking-tight text-foreground">
                  {campaign.title}
                </h1>
                <span className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${statClass(campaign.status)}`}>
                  {campaign.status.charAt(0).toUpperCase() + campaign.status.slice(1)}
                </span>
              </div>
              <p className="text-muted-foreground text-sm">
                {campaign.contactsCollected} of {campaign.targetContacts} contacts registered
              </p>
            </div>

            <div className="flex items-center gap-2">
              {contacts && contacts.length > 0 && (
                <button
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border bg-card text-sm font-medium text-foreground hover:bg-secondary transition-colors"
                >
                  <Download className="w-4 h-4" />
                  Export CSV
                </button>
              )}
              <button
                onClick={handleDownloadVcf}
                disabled={!isCompleted}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors
                  ${isCompleted
                    ? 'bg-primary text-primary-foreground hover:bg-primary/90 shadow-[0_0_15px_rgba(22,163,74,0.3)]'
                    : 'bg-card border border-border text-muted-foreground cursor-not-allowed opacity-60'}
                `}
              >
                {isCompleted ? <Download className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                Download VCF file
              </button>
              <button
                onClick={handleDownloadForWhatsApp}
                disabled={!isCompleted}
                title="Download this VCF, then attach it in WhatsApp using Document"
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border text-sm font-medium transition-colors
                  ${isCompleted ? 'bg-card text-foreground hover:bg-secondary' : 'bg-card text-muted-foreground cursor-not-allowed opacity-60'}`}
              >
                <Download className="w-4 h-4" />
                Download for WhatsApp
              </button>
            </div>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            In WhatsApp choose paperclip → Document → Browse → Downloads. Do not share the VCF from your phone’s Contacts app.
          </p>
          </div>
        ) : null}
      </div>

      {campaign && !loadingCampaign && (
        <section className="space-y-5 rounded-[5px] border border-border bg-card p-5">
          <div>
            <h2 className="font-semibold text-foreground">Next VCF & completion alerts</h2>
            <p className="mt-1 text-sm text-muted-foreground">Add the next campaign’s submission link. Visitors will see a “Join next VCF” button after this campaign fills.</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="url"
              value={nextVcfUrl}
              onChange={(event) => setNextVcfUrl(event.target.value)}
              placeholder="https://your-site/submit/next-campaign-token"
              aria-label="Next VCF submission page URL"
              className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
            />
            <button onClick={saveNextVcfUrl} disabled={savingNextLink} className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60">
              <Save className="h-4 w-4" />{savingNextLink ? 'Saving…' : 'Save next link'}
            </button>
          </div>
          <div className="flex flex-col gap-2 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium text-foreground">Notify me when this campaign is full</p>
              <p className="text-xs text-muted-foreground">Alerts are checked while the dashboard is open in this browser.</p>
            </div>
            <button onClick={enableCompletionNotifications} disabled={notificationsEnabled} className="inline-flex items-center justify-center gap-2 rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-secondary disabled:opacity-60">
              <Bell className="h-4 w-4" />{notificationsEnabled ? 'Alerts enabled' : 'Turn on notifications'}
            </button>
          </div>
          <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium text-foreground">Email the completed VCF to participants</p>
              <p className="text-xs text-muted-foreground">
                {isCompleted
                  ? `${participantEmailCount} unique participant email${participantEmailCount === 1 ? '' : 's'} collected. Addresses are hidden from one another.`
                  : 'Available after the campaign reaches its target.'}
              </p>
              {vcfEmailSentAt && <p className="mt-1 text-xs text-green-500">Last sent {format(new Date(vcfEmailSentAt), 'MMM d, yyyy · h:mm a')}. You can send it again.</p>}
            </div>
            <button
              onClick={emailVcfToParticipants}
              disabled={!isCompleted || participantEmailCount === 0 || sendingVcfEmail}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Mail className="h-4 w-4" />
              {sendingVcfEmail ? 'Sending VCF…' : vcfEmailSentAt ? 'Email VCF again' : 'Email VCF to participants'}
            </button>
          </div>
        </section>
      )}

      {/* WhatsApp group link banner */}
      {campaign && !loadingCampaign && campaign.groupLink && (
        <a
          href={campaign.groupLink}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-4 p-4 rounded-[5px] border border-green-500/30 bg-green-500/5 hover:bg-green-500/10 transition-colors group"
        >
          <div className="w-10 h-10 rounded-xl bg-green-500/15 flex items-center justify-center shrink-0">
            {/* WhatsApp icon */}
            <svg viewBox="0 0 24 24" className="w-5 h-5 fill-green-500">
              <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
            </svg>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-green-400">WhatsApp Group</p>
            <p className="text-xs text-muted-foreground truncate">{campaign.groupLink}</p>
          </div>
          <ExternalLink className="w-4 h-4 text-muted-foreground group-hover:text-green-400 transition-colors shrink-0" />
        </a>
      )}

      {/* Progress bar */}
      {campaign && !loadingCampaign && (
        <div className="bg-card rounded-[5px] border border-border p-5 space-y-4">
          <div className="grid grid-cols-3 gap-4 text-center">
            <div>
              <p className="text-xs text-muted-foreground mb-1">Registered</p>
              <p className="text-2xl font-extrabold text-foreground">{campaign.contactsCollected}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground mb-1">Target</p>
              <p className="text-2xl font-extrabold text-foreground">{campaign.targetContacts}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground mb-1">Remaining</p>
              <p className="text-2xl font-extrabold text-foreground">
                {Math.max(0, campaign.targetContacts - campaign.contactsCollected)}
              </p>
            </div>
          </div>
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Progress</span>
              <span className="font-bold text-foreground">{percent}%</span>
            </div>
            <div className="h-2 w-full bg-secondary rounded-full overflow-hidden">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${percent}%` }}
                transition={{ duration: 1, ease: 'easeOut' }}
                className={`h-full rounded-full ${isCompleted ? 'bg-green-500' : 'bg-primary shadow-[0_0_8px_rgba(22,163,74,0.4)]'}`}
              />
            </div>
          </div>
        </div>
      )}

      {/* Contact list */}
      <div className="bg-card rounded-[5px] border border-border overflow-hidden">
        <div className="flex items-center gap-2.5 px-6 py-4 border-b border-border">
          <Users className="w-4 h-4 text-primary" />
          <h2 className="font-semibold text-foreground">
            Registered Contacts
            {contacts && (
              <span className="ml-2 text-sm font-normal text-muted-foreground">({contacts.length})</span>
            )}
          </h2>
        </div>

        {isLoading ? (
          <div className="p-6 space-y-3">
            {Array(5).fill(0).map((_, i) => (
              <Skeleton key={i} className="h-14 rounded-xl bg-secondary/50" />
            ))}
          </div>
        ) : !contacts || contacts.length === 0 ? (
          <div className="py-20 flex flex-col items-center justify-center text-center px-6">
            <div className="w-16 h-16 rounded-full bg-secondary flex items-center justify-center mb-4">
              <Users className="w-8 h-8 text-muted-foreground" />
            </div>
            <p className="font-semibold text-foreground mb-1">No contacts yet</p>
            <p className="text-sm text-muted-foreground max-w-xs">
              Share your campaign link and contacts will appear here as people register.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border/60">
            {contacts.map((contact, i) => (
              <motion.div
                key={contact.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25, delay: i * 0.03 }}
                className="flex items-center justify-between px-6 py-4 hover:bg-secondary/30 transition-colors group"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                    <User className="w-4 h-4 text-primary" />
                  </div>
                  <div className="min-w-0">
                      <p className="font-semibold text-foreground truncate">{contact.name}</p>
                      {contact.email && <p className="mt-0.5 truncate text-xs text-muted-foreground">{contact.email}</p>}
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <Phone className="w-3 h-3 text-muted-foreground shrink-0" />
                      <p className="text-sm text-muted-foreground font-mono">{contact.phone}</p>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  {contact.submittedAt && (
                    <p className="text-xs text-muted-foreground hidden sm:block">
                      {format(new Date(contact.submittedAt), 'MMM d, yyyy · h:mm a')}
                    </p>
                  )}
                  <button
                    onClick={() => handleCopyPhone(contact.phone)}
                    className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary opacity-0 group-hover:opacity-100 transition-all outline-none"
                    title="Copy phone number"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
