import { useEffect, useRef, useState } from "react";
import {
  Action,
  ActionPanel,
  Alert,
  Color,
  Detail,
  Icon,
  List,
  Toast,
  closeMainWindow,
  confirmAlert,
  getPreferenceValues,
  open,
  showToast,
  useNavigation,
  type Application,
  Keyboard,
} from "@raycast/api";
import { instanceStore, recentStore, secretStore } from "../lib/appStores";
import {
  attemptLogin,
  attemptLoginWithTotpCode,
  fetchTargets,
  uniqueSources,
  validateCachedToken,
  type LoginOutcome,
} from "../lib/guac/auth";
import { logError, logInfo } from "../lib/log";
import { GuacClient } from "../lib/guac/client";
import { buildClientUrl, buildHomeUrl } from "../lib/guac/deeplink";
import { GuacApiError, scrubSecrets } from "../lib/guac/errors";
import { saveInstance } from "../lib/instanceService";
import type {
  ExpectedField,
  FlatTarget,
  GuacInstance,
  RecentConnection,
  TokenResponse,
} from "../types";
import EnrollmentView from "./EnrollmentView";
import InstanceForm from "./InstanceForm";
import LoginForm from "./LoginForm";
import TotpForm from "./TotpForm";
import {
  enrollmentFromField,
  enrollmentPresence,
} from "../lib/guac/enrollment";
import {
  autoAuthDecision,
  SessionIntentTracker,
  type TokenProbeOutcome,
} from "../lib/guac/sessionFlow";

interface ExtensionPreferences {
  browserApp?: Application;
  confirmBeforeLaunch?: boolean;
}

type Phase =
  | "list"
  | "login"
  | "totp"
  | "enrollment"
  | "enrollment-confirm"
  | "redirect"
  | "pick";

/** Auth intent: "auto" only probes the cached token; "explicit" runs the full cascade. */
type SessionMode = "auto" | "explicit";

interface PendingLogin {
  /** Instance this attempt belongs to — auth screens render/submit for it, never for the dropdown selection. */
  instanceId: string;
  username: string;
  password: string;
  remember: boolean;
}

/** A recent host picked before auth; auto-connected once its instance signs in. */
interface PendingConnect {
  instanceId: string;
  type: "c" | "g";
  connectionId: string;
}

function protocolIcon(protocol: string): Icon {
  switch (protocol.toLowerCase()) {
    case "ssh":
    case "telnet":
      return Icon.Terminal;
    case "rdp":
      return Icon.Monitor;
    case "vnc":
      return Icon.Eye;
    case "kubernetes":
    case "k8s":
      return Icon.Globe;
    case "balancing":
      return Icon.Layers;
    default:
      return Icon.ComputerChip;
  }
}

function timeAgo(ts: number): string {
  const seconds = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

/**
 * Main Connect flow + auth state machine.
 *
 * Opening the command runs in "auto" mode: only the preferred
 * instance's cached token is probed silently. If it is gone, the
 * user lands on the instance picker — password/TOTP prompts are
 * never sprung for an instance the user did not choose. Picking an
 * instance (or a recent host, which auto-connects after sign-in)
 * runs "explicit" mode: cached token → Keychain password → TOTP /
 * enrollment → host list. Every auth screen offers Switch Instance
 * back to the picker. REDIRECT (Duo/SSO) diverts to the browser.
 */
export default function ConnectView({
  recentsOnly = false,
}: {
  recentsOnly?: boolean;
}) {
  const { push, pop } = useNavigation();
  const prefs = getPreferenceValues<ExtensionPreferences>();

  const [instances, setInstances] = useState<GuacInstance[] | undefined>(
    undefined,
  );
  const [selectedInstanceId, setSelectedInstanceId] = useState<string>("");
  const [phase, setPhase] = useState<Phase>("list");
  const [targets, setTargets] = useState<FlatTarget[]>([]);
  const [recents, setRecents] = useState<RecentConnection[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [dataSource, setDataSource] = useState<string>("default");
  const [activeDataSources, setActiveDataSources] = useState<string[]>([]);
  const [fetchError, setFetchError] = useState<string | undefined>(undefined);
  const [loginError, setLoginError] = useState<string | undefined>(undefined);
  const [totpError, setTotpError] = useState<string | undefined>(undefined);
  const [pending, setPending] = useState<PendingLogin | null>(null);
  const [redirectUrl, setRedirectUrl] = useState<string>("");
  const [enrollmentField, setEnrollmentField] = useState<
    ExpectedField | undefined
  >(undefined);
  const [enrollmentError, setEnrollmentError] = useState<string | undefined>(
    undefined,
  );
  /** Recents across all instances, for the picker. */
  const [allRecents, setAllRecents] = useState<RecentConnection[]>([]);
  /** Instance whose cached session was found expired on auto-probe (picker badge). */
  const [needsAuthInstanceId, setNeedsAuthInstanceId] = useState<
    string | undefined
  >(undefined);
  const pendingConnectRef = useRef<PendingConnect | null>(null);
  /**
   * Instance the current session/auth attempt belongs to, set
   * atomically with each new intent. Deliberately separate from
   * `selectedInstanceId` (the dropdown): auth screens and host
   * actions always use the session instance.
   */
  const [sessionInstanceId, setSessionInstanceId] = useState<string>("");
  /** Generation guard: stale async continuations (superseded intents) must not mutate state. */
  const intentRef = useRef(new SessionIntentTracker());

  const activeInstanceIdRef = useRef<string>("");
  const sessionInstance = instances?.find((i) => i.id === sessionInstanceId);
  /** Instance an in-flight login attempt belongs to (from pending credentials), for auth screens. */
  const authInstance = pending
    ? (instances?.find((i) => i.id === pending.instanceId) ?? sessionInstance)
    : sessionInstance;

  function isCurrent(gen: number): boolean {
    return intentRef.current.isCurrent(gen);
  }

  function dropStale(gen: number, where: string, instName: string): void {
    logInfo(
      `dropped stale ${where} gen=${gen} current=${intentRef.current.current()} instance=${instName}`,
    );
  }

  /* ---------- Keychain helpers: never let a Keychain failure kill the flow ---------- */
  async function safeGetPassword(
    id: string,
    username: string,
  ): Promise<string | null> {
    try {
      return await secretStore.getPassword(id, username);
    } catch {
      return null;
    }
  }
  async function safeGetToken(
    id: string,
    username: string,
  ): Promise<string | null> {
    try {
      return await secretStore.getToken(id, username);
    } catch {
      return null;
    }
  }
  async function safeSetPassword(
    id: string,
    username: string,
    password: string,
  ): Promise<boolean> {
    try {
      await secretStore.setPassword(id, username, password);
      return true;
    } catch {
      return false;
    }
  }
  async function safeSetToken(
    id: string,
    username: string,
    token: string,
  ): Promise<void> {
    try {
      await secretStore.setToken(id, username, token);
    } catch {
      /* session still works in-memory */
    }
  }
  async function safeDeleteToken(id: string, username: string): Promise<void> {
    try {
      await secretStore.deleteToken(id, username);
    } catch {
      /* ignore */
    }
  }

  /* ---------- Session bootstrap ---------- */

  async function loadInstances(): Promise<GuacInstance[]> {
    const list = await instanceStore.list();
    setInstances(list);
    return list;
  }

  async function loadAllRecents(): Promise<RecentConnection[]> {
    const list = await recentStore.list().catch(() => [] as RecentConnection[]);
    setAllRecents(list);
    return list;
  }

  async function goToPicker(
    gen: number | undefined,
    reasonInstanceId?: string,
  ): Promise<void> {
    if (reasonInstanceId) setNeedsAuthInstanceId(reasonInstanceId);
    await loadAllRecents();
    if (gen !== undefined && !isCurrent(gen)) {
      dropStale(gen, "goToPicker", reasonInstanceId ?? "(picker)");
      return;
    }
    logInfo(`goToPicker reasonInstance=${reasonInstanceId ?? "(none)"}`);
    setPhase("pick");
    setIsLoading(false);
  }

  /** Explicit pick from the picker: sign in to this instance, then show its hosts. */
  function pickInstance(inst: GuacInstance): void {
    pendingConnectRef.current = null;
    logInfo(`pickInstance instance=${inst.name}`);
    void startSession(inst, "explicit");
  }

  /** Explicit pick of a recent host: sign in to its instance, then auto-connect. */
  function pickRecent(r: RecentConnection): void {
    const inst = instances?.find((i) => i.id === r.instanceId);
    if (!inst) return;
    pendingConnectRef.current = {
      instanceId: r.instanceId,
      type: r.type,
      connectionId: r.connectionId,
    };
    logInfo(`pickRecent instance=${inst.name} target=${r.name}`);
    void startSession(inst, "explicit");
  }

  /** Escape hatch from every auth screen: abandon in-flight auth, back to the picker. */
  function switchInstance(): void {
    // Invalidate any in-flight attempt so its late resolution cannot
    // resurrect prompts for the abandoned instance.
    const gen = intentRef.current.invalidate();
    pendingConnectRef.current = null;
    setPending(null);
    setEnrollmentField(undefined);
    setEnrollmentError(undefined);
    setTotpError(undefined);
    setLoginError(undefined);
    setRedirectUrl("");
    setSessionInstanceId("");
    activeInstanceIdRef.current = "";
    logInfo("switchInstance -> picker");
    void goToPicker(gen);
  }

  async function startSession(
    next: GuacInstance,
    mode: SessionMode = "explicit",
  ): Promise<void> {
    logInfo(
      `startSession mode=${mode} instance=${next.name} base=${next.baseUrl} authType=${next.authType}`,
    );
    if (activeInstanceIdRef.current === next.id && phase === "list") return;
    // New intent: supersedes any in-flight attempt for another instance.
    const gen = intentRef.current.begin();
    activeInstanceIdRef.current = next.id;
    setSelectedInstanceId(next.id);
    setSessionInstanceId(next.id);
    setPhase("list");
    setIsLoading(true);
    setLoginError(undefined);
    setTotpError(undefined);
    setFetchError(undefined);
    setEnrollmentField(undefined);
    setEnrollmentError(undefined);
    setPending(null);
    // Never show/connect the previous instance's hosts under this one.
    setTargets([]);
    setRecents([]);
    setAuthToken(null);
    setActiveDataSources([]);
    await instanceStore.setLastInstanceId(next.id).catch(() => {});
    if (!isCurrent(gen)) {
      dropStale(gen, "startSession(setLast)", next.name);
      return;
    }
    const client = new GuacClient(next.baseUrl);

    // 1) Cached token? (the only step auto mode is allowed to take)
    const session = await instanceStore
      .getSession(next.id)
      .catch(() => undefined);
    const tokenUsername = session?.username ?? next.username;
    const cached = await safeGetToken(next.id, tokenUsername);
    logInfo(
      `startSession cachedToken=${cached ? "present" : "none"} sessionDataSource=${session?.dataSource ?? "(none)"} sessionSources=[${(session?.availableDataSources ?? []).join(",")}]`,
    );
    if (!isCurrent(gen)) {
      dropStale(gen, "startSession(tokenFetch)", next.name);
      return;
    }
    let probe: TokenProbeOutcome = cached ? "expired" : "none";
    if (cached) {
      const outcome = await validateCachedToken(client, cached);
      if (!isCurrent(gen)) {
        dropStale(gen, "startSession(validate)", next.name);
        return;
      }
      if (outcome.status === "ok") {
        await finishLogin(next, outcome.token, { keepPassword: false }, gen);
        return;
      }
      if (outcome.status === "redirect" && mode === "explicit") {
        setRedirectUrl(outcome.url);
        setPhase("redirect");
        setIsLoading(false);
        return;
      }
      if (outcome.status === "invalid") {
        await safeDeleteToken(next.id, tokenUsername);
        await instanceStore.clearSession(next.id).catch(() => {});
      }
      if (outcome.status === "error") {
        probe = "error";
        await showToast({
          style: Toast.Style.Failure,
          title: "Could not validate saved session",
          message: scrubSecrets(outcome.error.message),
        });
      }
      // needs-totp / enrollment on reauth are not expected; probe stays "expired".
    }

    // Auto mode stops here: never spring password/TOTP prompts for an
    // instance the user did not choose. Single-instance setups fall
    // through to full auth (there is no alternative to pick).
    if (mode === "auto") {
      const count = (await instanceStore.list().catch(() => [])).length || 1;
      if (!isCurrent(gen)) {
        dropStale(gen, "startSession(autoCount)", next.name);
        return;
      }
      const decision = autoAuthDecision(count, probe);
      logInfo(
        `autoAuth decision=${decision} probe=${probe} instances=${count}`,
      );
      if (decision === "pick") {
        await goToPicker(gen, next.id);
        return;
      }
    }

    // 2) Keychain password?
    const savedPassword = await safeGetPassword(next.id, next.username);
    logInfo(
      `startSession keychainPassword=${savedPassword ? "present" : "none"} username=${next.username}`,
    );
    if (!isCurrent(gen)) {
      dropStale(gen, "startSession(keychainFetch)", next.name);
      return;
    }
    if (savedPassword) {
      await doPasswordLogin(
        next,
        client,
        next.username,
        savedPassword,
        true,
        undefined,
        true,
        false,
        gen,
      );
      return;
    }

    // 3) Prompt.
    setIsLoading(false);
    setPhase("login");
  }

  async function finishLogin(
    inst: GuacInstance,
    token: TokenResponse,
    opts: {
      keepPassword: boolean;
      username?: string;
      password?: string;
      remember?: boolean;
    },
    gen: number,
  ): Promise<void> {
    if (!isCurrent(gen)) {
      dropStale(gen, "finishLogin(entry)", inst.name);
      return;
    }
    const username = token.username || opts.username || inst.username;
    let savedToKeychain = opts.keepPassword;
    if (opts.password && opts.remember) {
      savedToKeychain = await safeSetPassword(inst.id, username, opts.password);
    }
    await safeSetToken(inst.id, username, token.authToken);
    await instanceStore
      .setSession({
        instanceId: inst.id,
        dataSource: token.dataSource,
        availableDataSources: token.availableDataSources,
        username,
        obtainedAt: Date.now(),
      })
      .catch(() => {});

    if (!isCurrent(gen)) {
      dropStale(gen, "finishLogin(storage)", inst.name);
      return;
    }
    logInfo(
      `finishLogin gen=${gen} username=${username} dataSource=${token.dataSource} availableDataSources=[${token.availableDataSources.join(",")}] keychainPasswordSaved=${savedToKeychain}`,
    );
    setPending(null);
    setEnrollmentField(undefined);
    setEnrollmentError(undefined);
    setNeedsAuthInstanceId(undefined);
    setAuthToken(token.authToken);
    setDataSource(token.dataSource);
    setActiveDataSources(uniqueSources(token));
    setFetchError(undefined);
    setPhase("list");
    setLoginError(undefined);
    setTotpError(undefined);

    if (opts.password && opts.remember && !savedToKeychain) {
      await showToast({
        style: Toast.Style.Failure,
        title: "Signed in, but Keychain save failed",
        message: "You'll be asked for the password again next time.",
      });
    }
    const loaded = await loadTargets(
      inst,
      new GuacClient(inst.baseUrl),
      token,
      gen,
    );
    if (!isCurrent(gen)) {
      dropStale(gen, "finishLogin(loadTargets)", inst.name);
      return;
    }

    // A recent host picked in the picker connects automatically once
    // its instance is signed in (resolved against the fresh list so
    // the data source is correct). Token passed explicitly because
    // authToken state has not re-rendered yet.
    const pendingConnect = pendingConnectRef.current;
    if (pendingConnect && pendingConnect.instanceId === inst.id) {
      pendingConnectRef.current = null;
      const target = loaded.find(
        (t) =>
          t.type === pendingConnect.type &&
          t.id === pendingConnect.connectionId,
      );
      if (target) {
        logInfo(
          `auto-connect pending target=${target.name} type=${target.type} dataSource=${target.dataSource}`,
        );
        await connectTo(inst, target, token.authToken);
      } else {
        logInfo("auto-connect target no longer in host list");
        await showToast({
          style: Toast.Style.Failure,
          title: "Host no longer available",
          message:
            "Signed in, but that recent host is not in the current host list.",
        });
      }
    }
  }

  async function loadTargets(
    inst: GuacInstance,
    client: GuacClient,
    token: TokenResponse,
    gen: number,
  ): Promise<FlatTarget[]> {
    if (!isCurrent(gen)) {
      dropStale(gen, "loadTargets(entry)", inst.name);
      return [];
    }
    setIsLoading(true);
    logInfo(
      `loadTargets start instance=${inst.name} username=${token.username} sources=[${uniqueSources(token).join(",")}]`,
    );
    try {
      const [list, recentList] = await Promise.all([
        fetchTargets(client, token),
        recentStore.list(inst.id),
      ]);
      if (!isCurrent(gen)) {
        dropStale(gen, "loadTargets(fetch)", inst.name);
        return [];
      }
      logInfo(
        `loadTargets done targets=${list.length} recents=${recentList.length}`,
      );
      setFetchError(undefined);
      setTargets(list);
      setRecents(recentList);
      return list;
    } catch (err) {
      if (!isCurrent(gen)) {
        dropStale(gen, "loadTargets(error)", inst.name);
        return [];
      }
      logError("loadTargets failed", err);
      if (err instanceof GuacApiError && err.isInvalidCredentials) {
        await safeDeleteToken(inst.id, token.username || inst.username);
        setAuthToken(null);
        setLoginError("Your Guacamole session expired. Sign in again.");
        setPhase("login");
      } else {
        const message =
          err instanceof Error ? scrubSecrets(err.message) : "Unknown error";
        setFetchError(message);
        await showToast({
          style: Toast.Style.Failure,
          title: "Could not load hosts",
          message,
        });
        setTargets([]);
        setRecents(await recentStore.list(inst.id));
      }
    } finally {
      // A superseded attempt must not clear the newer attempt's spinner.
      if (isCurrent(gen)) setIsLoading(false);
    }
    return [];
  }

  async function handleOutcome(
    inst: GuacInstance,
    client: GuacClient,
    outcome: LoginOutcome,
    creds: PendingLogin,
    fromKeychain: boolean,
    wasTotpAttempt: boolean,
    enrollmentAttempt = false,
    gen: number,
  ): Promise<void> {
    if (!isCurrent(gen)) {
      dropStale(gen, "handleOutcome(entry)", inst.name);
      return;
    }
    logInfo(
      `handleOutcome gen=${gen} status=${outcome.status} wasTotpAttempt=${wasTotpAttempt} enrollmentAttempt=${enrollmentAttempt} username=${creds.username} instance=${inst.name}`,
    );
    switch (outcome.status) {
      case "ok":
        await finishLogin(
          inst,
          outcome.token,
          {
            keepPassword: !wasTotpAttempt,
            username: creds.username,
            password: creds.password,
            remember: creds.remember,
          },
          gen,
        );
        if (enrollmentAttempt && isCurrent(gen)) {
          await showToast({
            style: Toast.Style.Success,
            title: "TOTP enrollment complete",
            message: `${inst.name} — future sign-ins will ask for a code.`,
          });
        }
        return;
      case "needs-totp":
        if (enrollmentAttempt) {
          // Not expected (a code was submitted); keep the user in the
          // confirm form rather than dropping enrollment context.
          setEnrollmentError(
            "Guacamole asked for a code again. Enter a fresh code from the app entry you just added.",
          );
          setPhase("enrollment-confirm");
          setIsLoading(false);
          return;
        }
        setPending(creds);
        setTotpError(undefined);
        setPhase("totp");
        setIsLoading(false);
        return;
      case "enrollment-required": {
        // Keep the accepted first-factor credentials in memory so the
        // confirm attempt can resubmit them with the enrollment code.
        setPending(creds);
        const field = outcome.error.totpField();
        setEnrollmentField(field);
        setEnrollmentError(undefined);
        logInfo(
          `enrollment material ${enrollmentPresence(enrollmentFromField(field, creds.username))}`,
        );
        setPhase("enrollment");
        setIsLoading(false);
        return;
      }
      case "redirect":
        setRedirectUrl(outcome.url);
        setPhase("redirect");
        setIsLoading(false);
        return;
      case "invalid": {
        setIsLoading(false);
        if (enrollmentAttempt) {
          setEnrollmentError(
            "That code didn't work — it may have expired or already been used. Enter a fresh code; the QR/secret on the previous screen is still valid.",
          );
          setPhase("enrollment-confirm");
          return;
        }
        if (wasTotpAttempt) {
          setTotpError(
            "That code didn't work — it may have expired or already been used. Enter a fresh code from your authenticator app.",
          );
          setPhase("totp");
          return;
        }
        if (fromKeychain) {
          try {
            await secretStore.deletePassword(inst.id, creds.username);
          } catch {
            /* ignore */
          }
          await safeDeleteToken(inst.id, creds.username);
          await showToast({
            style: Toast.Style.Failure,
            title: "Saved password rejected",
            message:
              "Guacamole no longer accepts it — the saved copy was removed.",
          });
        }
        if (!isCurrent(gen)) {
          dropStale(gen, "handleOutcome(invalid)", inst.name);
          return;
        }
        setPending(null);
        setLoginError(
          "Guacamole rejected those credentials. Check the username and password.",
        );
        setPhase("login");
        return;
      }
      case "error":
        setIsLoading(false);
        await showToast({
          style: Toast.Style.Failure,
          title: "Sign-in failed",
          message: scrubSecrets(outcome.error.message),
        });
        if (!isCurrent(gen)) {
          dropStale(gen, "handleOutcome(error)", inst.name);
          return;
        }
        if (enrollmentAttempt) {
          // Wrong enrollment codes come back as generic errors
          // (e.g. "Provided TOTP code is not valid"), not
          // INVALID_CREDENTIALS — stay in the confirm form.
          setEnrollmentError(scrubSecrets(outcome.error.message));
          setPhase("enrollment-confirm");
        } else if (wasTotpAttempt) {
          setTotpError(scrubSecrets(outcome.error.message));
          setPhase("totp");
        } else {
          setLoginError(scrubSecrets(outcome.error.message));
          setPhase("login");
        }
        return;
      default:
        return;
    }
  }

  async function doPasswordLogin(
    inst: GuacInstance,
    client: GuacClient,
    username: string,
    password: string,
    remember: boolean,
    totpCode: string | undefined,
    fromKeychain = false,
    enrollmentAttempt = false,
    gen?: number,
  ): Promise<void> {
    // Form submits belong to the current intent; startSession passes its gen explicitly.
    const attemptGen = gen ?? intentRef.current.current();
    setIsLoading(true);
    const creds: PendingLogin = {
      instanceId: inst.id,
      username,
      password,
      remember,
    };
    const outcome = totpCode
      ? await attemptLoginWithTotpCode(client, username, password, totpCode)
      : await attemptLogin(client, username, password);
    if (!isCurrent(attemptGen)) {
      dropStale(attemptGen, "doPasswordLogin(outcome)", inst.name);
      return;
    }
    await handleOutcome(
      inst,
      client,
      outcome,
      creds,
      fromKeychain,
      Boolean(totpCode),
      enrollmentAttempt,
      attemptGen,
    );
  }

  /* ---------- Initial load ---------- */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const list = await loadInstances();
      if (cancelled) return;
      if (!list.length) {
        setIsLoading(false);
        return;
      }
      const lastId = await instanceStore
        .getLastInstanceId()
        .catch(() => undefined);
      const preferred =
        list.find((i) => i.id === lastId) ??
        list.find((i) => i.isDefault) ??
        list[0];
      // Auto mode: silently probe the cached token only. If it is
      // gone, the picker decides — never an unbidden TOTP prompt.
      await startSession(preferred, "auto");
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /* ---------- Connect actions ---------- */

  function targetFromRecent(r: RecentConnection): FlatTarget {
    return {
      id: r.connectionId,
      type: r.type,
      name: r.name,
      protocol: r.protocol,
      groupPath: r.groupPath,
      dataSource,
    };
  }

  async function connectTo(
    inst: GuacInstance,
    target: FlatTarget,
    tokenOverride?: string,
  ): Promise<void> {
    const token = tokenOverride ?? authToken;
    if (!token) {
      await showToast({ style: Toast.Style.Failure, title: "Not signed in" });
      return;
    }
    if (sessionInstanceId && inst.id !== sessionInstanceId) {
      logInfo(
        `dropped stale connectTo instance=${inst.name} sessionInstanceId=${sessionInstanceId}`,
      );
      await showToast({
        style: Toast.Style.Failure,
        title: "Instance changed",
        message: "That host belongs to the previous instance — pick it again.",
      });
      return;
    }
    if (prefs.confirmBeforeLaunch) {
      const confirmed = await confirmAlert({
        title: `Connect to ${target.name}?`,
        message: `${inst.name} · ${target.protocol}${target.groupPath ? ` · ${target.groupPath}` : ""}`,
        primaryAction: { title: "Connect", style: Alert.ActionStyle.Default },
      }).catch(() => false);
      if (!confirmed) return;
    }
    await recentStore.record(inst.id, target);
    setRecents(await recentStore.list(inst.id));
    await loadAllRecents();
    logInfo(
      `connectTo instance=${inst.name} target=${target.name} protocol=${target.protocol} type=${target.type} dataSource=${target.dataSource || dataSource} id=${target.id}`,
    );
    const url = buildClientUrl(inst.baseUrl, token, {
      id: target.id,
      type: target.type,
      dataSource: target.dataSource || dataSource,
    });
    try {
      await open(url, prefs.browserApp ?? undefined);
      await showToast({
        style: Toast.Style.Success,
        title: `Opening ${target.name}…`,
      });
      await closeMainWindow({ clearRootSearch: true }).catch(() => {});
    } catch {
      await showToast({
        style: Toast.Style.Failure,
        title: "Could not open the browser",
      });
    }
  }

  async function togglePin(r: RecentConnection): Promise<void> {
    await recentStore.setPinned(
      r.instanceId,
      r.type,
      r.connectionId,
      !r.pinned,
    );
    setRecents(await recentStore.list(r.instanceId));
    await loadAllRecents();
  }

  async function removeRecent(r: RecentConnection): Promise<void> {
    await recentStore.remove(r.instanceId, r.type, r.connectionId);
    setRecents(await recentStore.list(r.instanceId));
    await loadAllRecents();
  }

  function showDetails(inst: GuacInstance, target: FlatTarget): void {
    push(
      <Detail
        markdown={[
          `# ${target.name}`,
          "",
          `- **Instance:** ${inst.name} (${inst.baseUrl})`,
          `- **Protocol:** ${target.protocol}`,
          `- **Group:** ${target.groupPath || "—"}`,
          `- **Type:** ${target.type === "c" ? "Connection" : "Balancing group"}`,
          `- **ID:** \`${target.id}\``,
          `- **Data source:** ${target.dataSource || dataSource}`,
          `- **Active sessions:** ${target.activeConnections ?? "—"}`,
        ].join("\n")}
        actions={
          <ActionPanel>
            <Action
              title="Connect"
              icon={Icon.Play}
              onAction={() => void connectTo(inst, target)}
            />
            <Action.OpenInBrowser
              title="Open Instance Home"
              url={buildHomeUrl(inst.baseUrl, authToken ?? undefined)}
            />
          </ActionPanel>
        }
      />,
    );
  }

  /* ---------- Instance creation (empty state) ---------- */

  function pushAddInstanceForm(): void {
    push(
      <InstanceForm
        onSubmit={async (input) => {
          const result = await saveInstance(instanceStore, secretStore, input);
          await showToast({
            style:
              result.outcome === "invalid" || result.outcome === "unreachable"
                ? Toast.Style.Failure
                : Toast.Style.Success,
            title: result.instance.name,
            message: result.message,
          });
          pop();
          const list = await loadInstances();
          activeInstanceIdRef.current = "";
          const created = list.find((i) => i.id === result.instance.id);
          if (created) await startSession(created);
        }}
      />,
    );
  }

  /* ---------- Auth-phase views ---------- */

  if (instances && !instances.length) {
    return (
      <List>
        <List.EmptyView
          icon={Icon.Desktop}
          title="No Guacamole instances yet"
          description="Add a Guacamole server to get started. Passwords go to your macOS Keychain; TOTP codes are asked for at connect time."
          actions={
            <ActionPanel>
              <Action
                title="Add Instance"
                icon={Icon.Plus}
                onAction={pushAddInstanceForm}
              />
            </ActionPanel>
          }
        />
      </List>
    );
  }

  if (phase === "pick" && instances) {
    return (
      <List
        isLoading={isLoading}
        searchBarPlaceholder="Choose a Guacamole instance or recent host…"
      >
        {!recentsOnly ? (
          <List.Section title="Instances">
            {instances.map((inst) => (
              <List.Item
                key={inst.id}
                id={inst.id}
                title={inst.name}
                subtitle={inst.baseUrl}
                icon={{
                  source: inst.isDefault ? Icon.Star : Icon.Desktop,
                }}
                accessories={[
                  ...(inst.id === needsAuthInstanceId
                    ? [{ text: "Sign-in required" }]
                    : []),
                  { text: inst.username },
                  {
                    text:
                      inst.authType === "password-totp"
                        ? "TOTP"
                        : inst.authType === "password"
                          ? "Password"
                          : "SSO",
                  },
                ]}
                actions={
                  <ActionPanel>
                    <Action
                      title="Sign in & Show Hosts"
                      icon={Icon.Play}
                      onAction={() => pickInstance(inst)}
                    />
                    <Action.OpenInBrowser
                      title="Open in Browser"
                      url={buildHomeUrl(inst.baseUrl)}
                    />
                  </ActionPanel>
                }
              />
            ))}
          </List.Section>
        ) : null}
        {allRecents.length > 0 ? (
          <List.Section title="Recent Hosts">
            {allRecents.map((r) => {
              const inst = instances.find((i) => i.id === r.instanceId);
              return (
                <List.Item
                  key={`${r.instanceId}:${r.type}:${r.connectionId}`}
                  id={`${r.instanceId}:${r.type}:${r.connectionId}`}
                  title={r.name}
                  subtitle={
                    inst
                      ? `${inst.name}${r.groupPath ? ` · ${r.groupPath}` : ""}`
                      : r.groupPath || undefined
                  }
                  icon={{ source: protocolIcon(r.protocol) }}
                  accessories={[
                    ...(r.pinned
                      ? [{ icon: Icon.Pin, tooltip: "Pinned" }]
                      : []),
                    { text: timeAgo(r.lastUsedAt) },
                    { text: r.protocol.toUpperCase() },
                  ]}
                  actions={
                    <ActionPanel>
                      <Action
                        title="Connect"
                        icon={Icon.Play}
                        onAction={() => pickRecent(r)}
                      />
                      <Action
                        title={r.pinned ? "Unpin from Recent" : "Pin to Recent"}
                        icon={r.pinned ? Icon.PinDisabled : Icon.Pin}
                        onAction={() => void togglePin(r)}
                      />
                      <Action
                        title="Remove from Recent"
                        icon={Icon.Trash}
                        style={Action.Style.Destructive}
                        onAction={() => void removeRecent(r)}
                      />
                    </ActionPanel>
                  }
                />
              );
            })}
          </List.Section>
        ) : null}
      </List>
    );
  }

  if (authInstance && phase === "login") {
    return (
      <LoginForm
        instance={authInstance}
        errorMessage={loginError}
        onSwitchInstance={switchInstance}
        onSubmit={async (values) => {
          await doPasswordLogin(
            authInstance,
            new GuacClient(authInstance.baseUrl),
            values.username.trim(),
            values.password,
            values.remember,
            undefined,
          );
        }}
      />
    );
  }

  if (authInstance && phase === "totp" && pending) {
    return (
      <TotpForm
        instance={authInstance}
        username={pending.username}
        errorMessage={totpError}
        onSwitchInstance={switchInstance}
        onSubmit={async (code) => {
          await doPasswordLogin(
            authInstance,
            new GuacClient(authInstance.baseUrl),
            pending.username,
            pending.password,
            pending.remember,
            code,
          );
        }}
        onCancel={() => {
          setPending(null);
          setTotpError(undefined);
          setPhase("login");
        }}
      />
    );
  }

  if (authInstance && phase === "enrollment") {
    const info = enrollmentFromField(enrollmentField, pending?.username);
    return (
      <EnrollmentView
        instance={authInstance}
        info={info}
        onSwitchInstance={switchInstance}
        onConfirm={() => {
          setEnrollmentError(undefined);
          setPhase("enrollment-confirm");
        }}
        onCancel={() => {
          // Abandoning enrollment: the next password-only sign-in
          // makes Guacamole generate a fresh secret, invalidating
          // anything scanned from this screen.
          setPending(null);
          setEnrollmentField(undefined);
          setEnrollmentError(undefined);
          setPhase("login");
        }}
      />
    );
  }

  if (authInstance && phase === "enrollment-confirm" && pending) {
    const info = enrollmentFromField(enrollmentField, pending.username);
    return (
      <TotpForm
        mode="enroll"
        digits={info.digits}
        instance={authInstance}
        username={pending.username}
        errorMessage={enrollmentError}
        onSwitchInstance={switchInstance}
        onSubmit={async (code) => {
          await doPasswordLogin(
            authInstance,
            new GuacClient(authInstance.baseUrl),
            pending.username,
            pending.password,
            pending.remember,
            code,
            false,
            true,
          );
        }}
        onCancel={() => {
          setEnrollmentError(undefined);
          setPhase("enrollment");
        }}
      />
    );
  }

  if (sessionInstance && phase === "redirect") {
    return (
      <Detail
        markdown={[
          `# Browser sign-in required — ${sessionInstance.name}`,
          "",
          `This instance requires Duo / single sign-on, which must happen in a browser. Open the sign-in page, complete it there, then run Connect again.`,
          "",
          "_Note: hosts can't be deep-linked for redirect-based sign-in yet (the resulting token is bound to your browser session), so pick the host in Guacamole after signing in._",
        ].join("\n")}
        actions={
          <ActionPanel>
            <Action.OpenInBrowser
              title="Continue in Browser"
              url={redirectUrl || buildHomeUrl(sessionInstance.baseUrl)}
            />
            <Action
              title="Back to Sign-In"
              icon={Icon.ArrowLeft}
              onAction={() => setPhase("login")}
            />
            <Action
              title="Switch Instance"
              icon={Icon.ArrowLeft}
              shortcut={{ modifiers: ["cmd", "shift"], key: "i" }}
              onAction={switchInstance}
            />
          </ActionPanel>
        }
      />
    );
  }

  /* ---------- Host list ---------- */

  const recentKeySet = new Set(
    recents.map((r) => `${r.type}:${r.connectionId}`),
  );
  const targetKeySet = new Set(targets.map((t) => `${t.type}:${t.id}`));
  const visibleRecents = recentsOnly ? recents : recents;
  const allTargets = recentsOnly
    ? []
    : targets.filter((t) => !recentKeySet.has(`${t.type}:${t.id}`));

  const itemActions = (
    inst: GuacInstance,
    target: FlatTarget,
    recent?: RecentConnection,
  ) => (
    <ActionPanel>
      <Action
        title="Connect"
        icon={Icon.Play}
        onAction={() => void connectTo(inst, target)}
      />
      <Action
        title="Show Details"
        icon={Icon.Sidebar}
        shortcut={{ modifiers: ["cmd"], key: "i" }}
        onAction={() => showDetails(inst, target)}
      />
      {recent ? (
        <>
          <Action
            title={recent.pinned ? "Unpin from Recent" : "Pin to Recent"}
            icon={recent.pinned ? Icon.PinDisabled : Icon.Pin}
            shortcut={{ modifiers: ["cmd", "shift"], key: "p" }}
            onAction={() => void togglePin(recent)}
          />
          <Action
            title="Remove from Recent"
            icon={Icon.Trash}
            style={Action.Style.Destructive}
            onAction={() => void removeRecent(recent)}
          />
        </>
      ) : (
        <Action
          title="Pin to Recent"
          icon={Icon.Pin}
          shortcut={{ modifiers: ["cmd", "shift"], key: "p" }}
          onAction={async () => {
            const entry = await recentStore.record(inst.id, target);
            await recentStore.setPinned(
              inst.id,
              entry.type,
              entry.connectionId,
              true,
            );
            setRecents(await recentStore.list(inst.id));
          }}
        />
      )}
      {authToken ? (
        <Action.CopyToClipboard
          title="Copy Deep Link (Includes Token)"
          content={buildClientUrl(inst.baseUrl, authToken, {
            id: target.id,
            type: target.type,
            dataSource: target.dataSource || dataSource,
          })}
          shortcut={Keyboard.Shortcut.Common.Copy}
        />
      ) : null}
      <Action.OpenInBrowser
        title="Open Instance Home"
        url={buildHomeUrl(inst.baseUrl, authToken ?? undefined)}
      />
    </ActionPanel>
  );

  return (
    <List
      isLoading={isLoading || !instances}
      searchBarPlaceholder={
        sessionInstance
          ? `Search hosts on ${sessionInstance.name}…`
          : "Search hosts…"
      }
      searchBarAccessory={
        instances && instances.length > 1 ? (
          <List.Dropdown
            tooltip="Guacamole instance"
            value={selectedInstanceId}
            onChange={(id) => {
              const next = instances.find((i) => i.id === id);
              if (next) void startSession(next);
            }}
          >
            {instances.map((i) => (
              <List.Dropdown.Item key={i.id} title={i.name} value={i.id} />
            ))}
          </List.Dropdown>
        ) : undefined
      }
    >
      {visibleRecents.length > 0 ? (
        <List.Section title="Recent" subtitle={sessionInstance?.name}>
          {visibleRecents.map((r) => {
            const missing =
              targets.length > 0 &&
              !targetKeySet.has(`${r.type}:${r.connectionId}`);
            const target = targetFromRecent(r);
            return (
              <List.Item
                key={`${r.type}:${r.connectionId}`}
                id={`${r.type}:${r.connectionId}`}
                title={r.name}
                subtitle={r.groupPath || undefined}
                icon={{
                  source: protocolIcon(r.protocol),
                  tintColor: missing ? Color.Red : undefined,
                }}
                accessories={[
                  ...(r.pinned ? [{ icon: Icon.Pin, tooltip: "Pinned" }] : []),
                  ...(missing
                    ? [{ text: "Not found" }]
                    : [{ text: timeAgo(r.lastUsedAt) }]),
                  { text: r.protocol.toUpperCase() },
                ]}
                actions={
                  sessionInstance
                    ? itemActions(sessionInstance, target, r)
                    : undefined
                }
              />
            );
          })}
        </List.Section>
      ) : null}

      {!recentsOnly && allTargets.length > 0 ? (
        <List.Section
          title={
            sessionInstance
              ? `All Hosts — ${sessionInstance.name}`
              : "All Hosts"
          }
        >
          {allTargets.map((t) => (
            <List.Item
              key={`${t.type}:${t.id}`}
              id={`${t.type}:${t.id}`}
              title={t.name}
              subtitle={t.groupPath || undefined}
              icon={{ source: protocolIcon(t.protocol) }}
              accessories={[
                ...(t.activeConnections
                  ? [{ text: `${t.activeConnections} active` }]
                  : []),
                { text: t.protocol.toUpperCase() },
              ]}
              actions={
                sessionInstance ? itemActions(sessionInstance, t) : undefined
              }
            />
          ))}
        </List.Section>
      ) : null}

      {sessionInstance &&
      !isLoading &&
      targets.length === 0 &&
      recents.length === 0 ? (
        <List.EmptyView
          icon={Icon.Warning}
          title={fetchError ? "Couldn't load hosts" : "No hosts returned"}
          description={
            fetchError
              ? `Loading hosts from ${sessionInstance.name} failed: ${fetchError}\n\nData sources queried: ${activeDataSources.join(", ") || dataSource}. Full details are in the 'npm run dev' console (lines prefixed [guacamole]).`
              : `Guacamole returned 0 connections for ${sessionInstance.username} across data source(s): ${activeDataSources.join(", ") || dataSource}. Check in the Guacamole web UI that this account can see connections, and that connections exist under those data sources — then reload. Details are in the 'npm run dev' console ([guacamole] lines).`
          }
          actions={
            <ActionPanel>
              <Action
                title="Reload"
                icon={Icon.ArrowClockwise}
                onAction={() => {
                  activeInstanceIdRef.current = "";
                  void startSession(sessionInstance);
                }}
              />
              <Action.OpenInBrowser
                title="Open Instance Home"
                url={buildHomeUrl(
                  sessionInstance.baseUrl,
                  authToken ?? undefined,
                )}
              />
            </ActionPanel>
          }
        />
      ) : null}

      {recentsOnly && sessionInstance && !isLoading && recents.length === 0 ? (
        <List.EmptyView
          icon={Icon.Clock}
          title="No recent hosts yet"
          description="Hosts you connect to will appear here."
          actions={
            <ActionPanel>
              <Action.OpenInBrowser
                title="Open Instance Home"
                url={buildHomeUrl(
                  sessionInstance.baseUrl,
                  authToken ?? undefined,
                )}
              />
            </ActionPanel>
          }
        />
      ) : null}
    </List>
  );
}
