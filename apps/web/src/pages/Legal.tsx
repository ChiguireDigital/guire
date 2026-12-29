import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowRight, Check, Copy, FileText, Mail, Printer } from 'lucide-react';
import { useI18n } from '../i18n';
import { useApp } from '../store';
import { Logo } from '../components/Bits';
import { IgdbAttribution } from '../components/IgdbAttribution';
import {
  CLAIM_AMOUNT, CLAIM_DEADLINE_TEXT, CLAIM_SERVICE, LEGAL_PATHS, LEGAL_PROVIDER, LEGAL_UPDATED_LONG,
  SUPPORT_EMAIL, SITE_URL,
} from '../legal';
import type { LegalDoc } from '../legal';
import { REPO_URL } from '../version';

export type LegalPageDoc = LegalDoc;

const DOC_META: Record<LegalDoc, { titleKey: string; kicker: string; crumb: string }> = {
  privacy: { titleKey: 'legal.privacyTitle', kicker: 'LEGAL · PRIVACIDAD', crumb: 'Privacidad' },
  terms: { titleKey: 'legal.termsTitle', kicker: 'LEGAL · TÉRMINOS', crumb: 'Términos' },
  claims: { titleKey: 'legal.claimsTitle', kicker: 'LEGAL · LIBRO DE RECLAMACIONES', crumb: 'Libro de Reclamaciones' },
  support: { titleKey: 'legal.supportTitle', kicker: 'SOPORTE', crumb: 'Soporte' },
};

const NAV_DOCS: LegalDoc[] = ['privacy', 'terms', 'claims', 'support'];
const NAV_LABEL_KEY: Record<LegalDoc, string> = {
  privacy: 'legal.privacy',
  terms: 'legal.terms',
  claims: 'legal.claims',
  support: 'legal.support',
};

function LegalProviderLine() {
  return (
    <span>
      {LEGAL_PROVIDER.name} · RUC {LEGAL_PROVIDER.ruc} · {LEGAL_PROVIDER.tradeName} · {LEGAL_PROVIDER.address}
    </span>
  );
}

function LegalFrame({ doc, children, wide = false }: { doc: LegalDoc; children: ReactNode; wide?: boolean }) {
  const { t, lang } = useI18n();
  const { me } = useApp();
  const { pathname } = useLocation();
  const meta = DOC_META[doc];
  const title = t(meta.titleKey);

  useEffect(() => {
    const prev = document.title;
    document.title = `${title} · Güire`;
    return () => { document.title = prev; };
  }, [title]);

  return (
    <div className={`legal-page${wide ? ' is-wide' : ''}`}>
      <header className="legal-top">
        <div className="legal-top-inner">
          <Link to="/" className="legal-brand" aria-label="Güire">
            <Logo size={30} withText />
          </Link>
          <nav className="legal-nav" aria-label={t('legal.navAria')}>
            {NAV_DOCS.map((d) => (
              <Link
                key={d}
                to={LEGAL_PATHS[d]}
                className={`legal-nav-link${pathname === LEGAL_PATHS[d] ? ' is-active' : ''}`}
                aria-current={pathname === LEGAL_PATHS[d] ? 'page' : undefined}
              >
                {t(NAV_LABEL_KEY[d])}
              </Link>
            ))}
          </nav>
          <Link to={me ? '/' : '/login'} className="btn btn-ghost btn-sm legal-top-cta">
            {me ? t('legal.goToApp') : t('legal.signIn')} <ArrowRight size={13} />
          </Link>
        </div>
      </header>

      <main className="legal-main">
        <div className="legal-head">
          <div className="kicker">{meta.kicker}</div>
          <h1 className="legal-title">{title}</h1>
          {doc !== 'support' && <p className="legal-updated">{t('legal.updatedLabel')}: <b>{LEGAL_UPDATED_LONG}</b></p>}
          {doc !== 'support' && lang !== 'es' && (
            <div className="legal-lang-note" role="note">{t('legal.spanishOnly')}</div>
          )}
        </div>

        {children}

        <footer className="legal-foot">
          <div className="legal-foot-brand">
            <Logo size={26} withText />
            <p><LegalProviderLine /></p>
          </div>
          <div className="legal-foot-links">
            {NAV_DOCS.map((d) => (
              <Link key={d} to={LEGAL_PATHS[d]}>{t(NAV_LABEL_KEY[d])}</Link>
            ))}
            <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
          </div>
          <div className="legal-foot-bottom">
            <span>© 2026 Güire · GPL-3.0-only</span>
            <IgdbAttribution />
          </div>
        </footer>
      </main>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Política de Privacidad                                              */
/* ------------------------------------------------------------------ */

function PrivacyDoc() {
  return (
    <LegalFrame doc="privacy">
      <article className="legal-doc">
        <section>
          <h2>1. Responsable del tratamiento</h2>
          <p>
            Esta Política de Privacidad explica cómo <b>Güire</b> trata tus datos personales cuando usas la
            aplicación de escritorio para Windows, el sitio web <b>https://guire.app</b> y los servicios en la
            nube de Güire (en conjunto, el «Servicio»).
          </p>
          <dl className="legal-dl">
            <div><dt>Titular</dt><dd>MAYORA MARTINEZ DIEGO ALEJANDRO (persona natural con negocio)</dd></div>
            <div><dt>Nombre comercial</dt><dd>Güire</dd></div>
            <div><dt>RUC</dt><dd>15616569985</dd></div>
            <div><dt>Domicilio</dt><dd>Lima, Perú</dd></div>
            <div><dt>Correo de privacidad y soporte</dt><dd><a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></dd></div>
            <div><dt>Sitio web</dt><dd>{SITE_URL}</dd></div>
          </dl>
          <p>
            Güire es un proyecto independiente: no está afiliado a Valve Corporation ni a Steam, y Steam es una
            marca de Valve Corporation.
          </p>
        </section>

        <section>
          <h2>2. Alcance</h2>
          <p>
            Esta política se aplica al Servicio y no cubre sitios, aplicaciones o contenidos de terceros que
            puedas abrir desde Güire (por ejemplo, Steam, IGDB, GitHub, Ko-fi o Map Genie), que se rigen por sus
            propias políticas.
          </p>
          <p>
            Güire es <b>local-first</b>: tu biblioteca, tus logros, tus sesiones y tus ajustes viven en tu
            computadora. La sincronización en la nube y las funciones sociales son opcionales y solo funcionan con
            la cuenta de Steam con la que inicias sesión.
          </p>
        </section>

        <section>
          <h2>3. Datos que tratamos</h2>
          <h3>3.1. Cuenta y datos de Steam</h3>
          <p>
            Inicias sesión con <b>Steam OpenID</b>; Güire nunca ve ni almacena tu contraseña de Steam. A través de
            Steam obtenemos tu SteamID64, nombre de perfil, avatar, país, fecha de creación de la cuenta, lista de
            amigos, biblioteca de juegos, horas jugadas, logros, reseñas públicas y datos públicos de tu perfil.
          </p>
          <h3>3.2. Datos guardados en tu dispositivo</h3>
          <p>
            La aplicación guarda una base de datos SQLite y ajustes en <code>%LOCALAPPDATA%\Güire\data</code>:
            biblioteca, colección personal, horas, sesiones, preferencias (idioma, zona horaria, widget) y copias
            de seguridad locales (copias previas a migraciones, importaciones/restauraciones y copias diarias
            rotativas). Estas copias son locales y no se suben a la nube.
          </p>
          <h3>3.3. Datos sincronizados en Güire Cloud</h3>
          <p>
            Güire Cloud funciona sobre Cloudflare Workers y D1. Cuando usas la sincronización o las funciones
            sociales, almacenamos:
          </p>
          <ul>
            <li><b>Cuenta:</b> SteamID64, fecha de alta y un hash SHA-256 de tu token de sincronización (el token nunca se guarda en texto plano).</li>
            <li><b>Horas de juego:</b> minutos totales por juego y minutos por día y juego.</li>
            <li><b>Datos personales sincronizados:</b> colección (datos de Steam, juegos externos, plataforma, horas, fechas de finalización, notas), Metas, Listas, favoritos del perfil, portada del perfil, sesiones recientes (sesiones completas de 5 minutos o más) y presencia («jugando ahora»).</li>
            <li><b>Funciones sociales:</b> reseñas que publicas (texto, nota, plataforma y juego), «me gusta» en reseñas, <b>comentarios en reseñas</b> (texto, autor y fecha), retos y respuestas (incluidas las capturas que adjuntes) y notificaciones.</li>
            <li><b>Playground:</b> GOTY personales, favoritos por año, versus, tier lists (incluidos los elementos propios con su nombre e imagen opcional), sugerencias y guerras de OSTs.</li>
            <li><b>Lanzamientos:</b> Mi agenda (identificadores de los juegos guardados y fechas de alta o baja).</li>
            <li><b>Reportes de problemas:</b> mensaje, captura opcional, versión de la app, pantalla y SteamID si hay sesión iniciada.</li>
            <li><b>Libro de Reclamaciones:</b> los datos que consignes en el formulario (ver sección 3.6).</li>
            <li><b>Medidor de uso:</b> contadores diarios agregados (día UTC, número de solicitudes, filas leídas o escritas y tamaño de la base) para mantener el Servicio dentro de sus límites. No registra direcciones IP ni identidades.</li>
          </ul>
          <p>
            La biblioteca completa de Steam, los logros y la lista de amigos no se almacenan en Güire Cloud: se
            leen de Steam en cada dispositivo.
          </p>
          <h3>3.4. Datos de la web (guire.app)</h3>
          <ul>
            <li><b>Cookie de sesión <code>guire_web_session</code>:</b> token aleatorio que se guarda en tu navegador (30 días, HttpOnly, Secure, SameSite=Lax); en la base D1 solo se conserva su hash SHA-256. Se elimina al cerrar sesión.</li>
            <li><b>Cookie temporal <code>guire_web_state</code>:</b> se usa durante el inicio de sesión con Steam OpenID y caduca en minutos.</li>
            <li><b>Preferencias:</b> idioma y zona horaria (en D1 como <code>web_prefs</code> y en el almacenamiento local del navegador).</li>
            <li><b>Datos técnicos:</b> Cloudflare procesa tu dirección IP, agente de usuario y marcas de tiempo para entregar y proteger el Servicio y aplicar límites de tasa.</li>
            <li><b>Diagnóstico de errores:</b> si la web falla, se envía un registro técnico con el mensaje y la traza del error, la ruta, la versión, tu navegador y, si tienes sesión iniciada, tu SteamID. No incluye los campos de formularios ni los parámetros de la URL. Se usa solo para detectar y corregir fallos, se conserva 30 días y no se emplea para publicidad ni para crear perfiles.</li>
          </ul>
          <p>
            Güire no usa cookies publicitarias ni herramientas propias de analítica o seguimiento. El modo de
            acceso privado actual limita el inicio de sesión a las cuentas autorizadas.
          </p>
          <h3>3.5. Datos que no recopilamos</h3>
          <p>
            No solicitamos tu contraseña de Steam, no almacenamos datos de tarjetas de pago (hoy no hay pagos ni
            suscripciones) y no compramos datos personales a terceros.
          </p>
          <h3>3.6. Libro de Reclamaciones</h3>
          <p>
            Cuando registras una hoja en el <Link to="/libro-reclamaciones">Libro de Reclamaciones Virtual</Link>{' '}
            tratamos tu nombre completo, tipo y número de documento de identidad, domicilio, teléfono y correo
            electrónico; si eres menor de edad, los datos de tu padre, madre o representante; el tipo de
            solicitud (reclamo o queja), el detalle, tu pedido concreto, la fecha y hora de presentación, el código
            correlativo y las acciones de respuesta. La base legal es la Ley N.º 29571, Código de Protección y
            Defensa del Consumidor, y su Reglamento del Libro de Reclamaciones (D.S. N.º 011-2011-PCM y normas
            modificatorias).
          </p>
        </section>

        <section>
          <h2>4. Finalidades y base legal</h2>
          <ul>
            <li><b>Prestar el Servicio y sincronizar tus datos:</b> ejecución de la relación contractual y consentimiento para las funciones opcionales.</li>
            <li><b>Funciones sociales y Playground:</b> se activan cuando publicas o creas contenido; su visibilidad depende de cada función (por ejemplo, reseñas globales, comentarios o enlaces para compartir tier lists).</li>
            <li><b>Seguridad, prevención de abuso y límites de tasa:</b> interés legítimo.</li>
            <li><b>Soporte y atención de consultas:</b> consentimiento y ejecución de la relación.</li>
            <li><b>Libro de Reclamaciones y obligaciones legales:</b> cumplimiento de obligaciones legales.</li>
          </ul>
          <p>
            No vendemos ni cedemos datos personales con fines publicitarios, no elaboramos perfiles publicitarios
            y no tomamos decisiones automatizadas con efectos legales sobre ti.
          </p>
        </section>

        <section>
          <h2>5. Conservación y eliminación</h2>
          <ul>
            <li><b>Cuenta:</b> hasta que elimines tu cuenta o la solicites. Puedes eliminar tu cuenta y tus datos desde <b>Ajustes → Sesión</b> en la aplicación de escritorio, o escribir a <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>. La eliminación borra tus datos locales y solicita el borrado de tus datos en Güire Cloud (horas, colección, metas, listas, sesiones, favoritos, portada, presencia, reseñas, likes, comentarios, retos y respuestas).</li>
            <li><b>Reseñas y comentarios:</b> mientras estén publicados o hasta que los borres o elimines tu cuenta.</li>
            <li><b>Reportes de problemas:</b> se conservan para soporte; al eliminar tu cuenta se anonimizan (se elimina el vínculo con tu SteamID) salvo que pidas su borrado total.</li>
            <li><b>Limpieza automática diaria en Güire Cloud:</b> caché de IGDB/YouTube caducada, tombstones de borrado con más de 90 días, sesiones recientes de amigos con más de 30 días, presencia con más de 7 días, sesiones recientes de escritorio con más de 365 días, contadores de límite de tasa con más de 2 días y cuotas diarias de sincronización con más de 30 días.</li>
            <li><b>Cookies:</b> la sesión web dura hasta 30 días o hasta que cierres sesión; la cookie de estado caduca en minutos.</li>
            <li><b>Registros de errores:</b> los diagnósticos técnicos de errores de la web se eliminan automáticamente a los 30 días.</li>
            <li><b>Libro de Reclamaciones:</b> durante el tiempo necesario para atender la hoja y acreditar su cumplimiento ante la autoridad.</li>
          </ul>
        </section>

        <section>
          <h2>6. Destinatarios, encargados y terceros</h2>
          <ul>
            <li><b>Cloudflare, Inc.:</b> alojamiento de Güire Cloud (Workers, D1, caché, seguridad) y del correo de soporte y constancias.</li>
            <li><b>Valve Corporation / Steam:</b> inicio de sesión y datos de tu cuenta y de tus juegos.</li>
            <li><b>Twitch Interactive, Inc. / IGDB:</b> metadatos del catálogo global. IGDB se utiliza con atribución («Games metadata is powered by IGDB.com»).</li>
            <li><b>GitHub, Inc.:</b> código fuente, versiones y actualizaciones.</li>
            <li><b>Ko-fi:</b> enlace opcional para apoyo voluntario; Güire no registra ni rastrea contribuciones.</li>
            <li><b>Map Genie:</b> mapas interactivos opcionales que se cargan en un iframe solo cuando los abres; Map Genie puede usar sus propias cookies, anuncios y analítica bajo su propia política.</li>
            <li><b>Autoridades competentes:</b> cuando exista una obligación legal o requerimiento válido.</li>
          </ul>
          <p>
            Algunos proveedores tratan datos fuera del Perú (por ejemplo, en Estados Unidos). Al usar el Servicio
            aceptas las transferencias internacionales necesarias para su funcionamiento, amparadas en las
            medidas contractuales y de seguridad de nuestros proveedores. Güire no vende tus datos.
          </p>
        </section>

        <section>
          <h2>7. Tus derechos</h2>
          <p>
            De acuerdo con la Ley N.º 29733, Ley de Protección de Datos Personales, puedes ejercer tus derechos de
            acceso, rectificación, cancelación y oposición (ARCO), así como revocar tu consentimiento, sin costo
            alguno. Puedes hacerlo escribiendo a <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> desde el
            correo asociado o indicando tu SteamID; también puedes eliminar tu cuenta desde la app y borrar
            reseñas, comentarios, elementos de tu agenda o tier lists desde la propia interfaz.
          </p>
          <p>
            Si consideras que no atendimos tu solicitud, puedes presentar un reclamo ante la Autoridad Nacional de
            Protección de Datos Personales (ANPD) del Ministerio de Justicia y Derechos Humanos del Perú
            (<a href="https://www.gob.pe/minjus" target="_blank" rel="noreferrer">gob.pe/minjus</a>).
          </p>
        </section>

        <section>
          <h2>8. Seguridad</h2>
          <ul>
            <li>La web usa HTTPS (con HSTS en <code>guire.app</code>) y cookies HttpOnly y Secure.</li>
            <li>Los tokens de sincronización y de sesión se almacenan como hash SHA-256 y se revocan al cerrar sesión.</li>
            <li>El acceso a la web es privado durante la beta: solo las cuentas autorizadas pueden iniciar sesión.</li>
            <li>El actualizador de escritorio verifica la firma Ed25519 de cada instalador antes de aplicarlo.</li>
            <li>La aplicación no incluye claves de API ni secretos.</li>
          </ul>
          <p>Ningún sistema es absolutamente seguro; si detectas un incidente, escríbenos de inmediato.</p>
        </section>

        <section>
          <h2>9. Menores de edad</h2>
          <p>
            Güire no está dirigido a menores de 13 años y no recopilamos deliberadamente datos de menores de esa
            edad. Si eres menor de 18 años, usa Güire con la participación de tu padre, madre o tutor legal. Para registrar
            una hoja en el Libro de Reclamaciones cuando el consumidor es menor de edad, se requieren los datos de
            su padre, madre o representante.
          </p>
        </section>

        <section>
          <h2>10. Cambios en esta política</h2>
          <p>
            Podemos actualizar esta Política de Privacidad cuando evolucione el Servicio. Publicaremos la nueva
            versión en <Link to="/privacidad">guire.app/privacidad</Link> con su fecha de actualización y, si los
            cambios son sustanciales, lo comunicaremos en la app o por correo cuando corresponda.
          </p>
        </section>

        <section>
          <h2>11. Contacto</h2>
          <p>
            Para consultas, solicitudes sobre tus datos personales o soporte: <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
            También puedes usar el <Link to="/libro-reclamaciones">Libro de Reclamaciones Virtual</Link> o visitar
            la página de <Link to="/soporte">Soporte</Link>.
          </p>
        </section>
      </article>
    </LegalFrame>
  );
}

/* ------------------------------------------------------------------ */
/* Términos y Condiciones                                              */
/* ------------------------------------------------------------------ */

function TermsDoc() {
  return (
    <LegalFrame doc="terms">
      <article className="legal-doc">
        <section>
          <h2>1. Identificación del proveedor</h2>
          <p>
            Estos Términos y Condiciones regulan el uso de <b>Güire</b> (la aplicación de escritorio para
            Windows, el sitio web <b>https://guire.app</b> y los servicios en la nube de Güire). El proveedor del
            servicio es:
          </p>
          <dl className="legal-dl">
            <div><dt>Titular</dt><dd>MAYORA MARTINEZ DIEGO ALEJANDRO (persona natural con negocio)</dd></div>
            <div><dt>Nombre comercial</dt><dd>Güire</dd></div>
            <div><dt>RUC</dt><dd>15616569985</dd></div>
            <div><dt>Domicilio</dt><dd>Lima, Perú</dd></div>
            <div><dt>Correo de soporte</dt><dd><a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></dd></div>
            <div><dt>Sitio web</dt><dd>{SITE_URL}</dd></div>
          </dl>
        </section>

        <section>
          <h2>2. Aceptación y alcance</h2>
          <p>
            Al crear una cuenta, iniciar sesión o usar Güire aceptas estos Términos y la{' '}
            <Link to="/privacidad">Política de Privacidad</Link>. Si no estás de acuerdo, no uses el Servicio.
          </p>
          <p>
            El código fuente de Güire es software libre bajo la licencia GPL-3.0-only; el uso, copia y
            modificación del código se rige por esa licencia. Estos Términos regulan el servicio alojado
            (guire.app y Güire Cloud) y el uso de la aplicación tal como se distribuye.
          </p>
        </section>

        <section>
          <h2>3. Servicio gratuito</h2>
          <p>
            Güire es actualmente <b>gratuito</b>: no hay planes de pago, suscripciones ni compras dentro del
            Servicio. Las contribuciones voluntarias (por ejemplo, Ko-fi) son opcionales, no otorgan beneficios
            ni privilegios adicionales y no constituyen un pago por el Servicio.
          </p>
          <p>
            Si en el futuro se ofrecen funciones de pago, se informarán previamente sus condiciones, precios y
            alcance, y nunca se cobrará sin tu consentimiento expreso.
          </p>
        </section>

        <section>
          <h2>4. Requisitos y cuenta</h2>
          <ul>
            <li>Para usar la web y las funciones sociales debes iniciar sesión con una cuenta de Steam mediante Steam OpenID. Güire no recibe ni almacena tu contraseña de Steam.</li>
            <li>Debes tener al menos 13 años. Si eres menor de 18 años, debes contar con la autorización de tu padre, madre o tutor legal.</li>
            <li>La cuenta de Steam con la que inicias sesión es tu identificador ante Güire. Eres responsable de mantenerla segura y de la actividad realizada con ella.</li>
            <li>Podemos restringir o suspender el acceso si se incumplen estos Términos, si existe abuso o si es necesario por seguridad o mantenimiento.</li>
          </ul>
        </section>

        <section>
          <h2>5. Acceso privado (beta)</h2>
          <p>
            Actualmente Güire Web se encuentra en <b>acceso privado</b>: el sitio está disponible en línea, pero
            solo las cuentas de Steam expresamente autorizadas pueden iniciar sesión. Podemos ampliar, limitar o
            cerrar el acceso privado en cualquier momento. El acceso privado no genera derecho adquirido a
            mantener el acceso ni a condiciones especiales.
          </p>
        </section>

        <section>
          <h2>6. Uso aceptable</h2>
          <p>Al usar Güire te comprometes a no:</p>
          <ul>
            <li>Publicar reseñas, comentarios, tier lists, imágenes u otro contenido ilegal, engañoso, abusivo, discriminatorio, sexual, violento, spam, malware o que infrinja derechos de terceros.</li>
            <li>Usar contenido que no te pertenezca o sobre el que no tengas autorización, incluida la imagen que adjuntes a un elemento propio de una tier list.</li>
            <li>Intentar vulnerar la seguridad, acceder a cuentas ajenas, eludir límites de tasa, automatizar solicitudes abusivas o raspar el Servicio de forma que afecte su disponibilidad.</li>
            <li>Suplantar a otra persona o entidad, ni sugerir afiliación con Valve, Steam, IGDB, Cloudflare o cualquier otro tercero.</li>
          </ul>
          <p>
            Podemos retirar contenido o restringir funciones cuando incumplan estos Términos o cuando sea
            razonable para proteger a los usuarios o al Servicio.
          </p>
        </section>

        <section>
          <h2>7. Contenido del usuario</h2>
          <p>
            Conservas la titularidad de las reseñas, comentarios, tier lists, imágenes y demás contenido que
            publiques. Al publicarlo nos otorgas una licencia limitada, no exclusiva, gratuita y mundial para
            alojarlo, almacenarlo, reproducirlo y mostrarlo con el único fin de operar y prestar el Servicio
            (por ejemplo, mostrarlo a otros usuarios o al destinatario de un código de tier list).
          </p>
          <p>
            Declaras que tu contenido es veraz, que tienes derecho a publicarlo y que no infringe derechos de
            terceros. Puedes borrar tu contenido desde la interfaz; las copias de seguridad y registros técnicos
            pueden subsistir por el tiempo indicado en la Política de Privacidad. El contenido de las reseñas y
            comentarios es responsabilidad de quien lo publica y no necesariamente refleja la opinión de Güire.
          </p>
        </section>

        <section>
          <h2>8. Datos de juegos y servicios de terceros</h2>
          <p>
            Güire muestra datos de Steam, IGDB (Twitch Interactive) y otros terceros. No estamos afiliados a
            Valve Corporation, Steam, IGDB, Twitch ni a los titulares de los juegos mostrados. Los nombres,
            portadas, marcas y demás materiales pertenecen a sus respectivos titulares.
          </p>
          <p>
            Los datos de catálogo, lanzamientos, horas, logros o precios pueden ser inexactos, estar incompletos
            o cambiar sin aviso; se muestran «tal cual» y sin garantía. Algunos contenidos opcionales (mapas de
            Map Genie, vídeos de YouTube, enlaces a Ko-fi o GitHub) se rigen por los términos y políticas de sus
            proveedores.
          </p>
        </section>

        <section>
          <h2>9. Disponibilidad, cambios y actualizaciones</h2>
          <p>
            El Servicio es gratuito y se presta en su estado actual («as is») y según disponibilidad. No
            garantizamos que esté libre de errores, interrupciones ni pérdida de datos. Podemos modificar,
            suspender o descontinuar funciones, aplicar límites razonables de uso y publicar actualizaciones para
            la app de escritorio.
          </p>
          <p>
            Te recomendamos mantener tus propias copias de la información que te importe. Las copias locales de
            la app y la exportación de datos (cuando esté disponible) son herramientas para ello.
          </p>
        </section>

        <section>
          <h2>10. Propiedad intelectual</h2>
          <p>
            El nombre, logotipo, diseño y textos propios de Güire son de su titular. El código fuente se
            distribuye bajo GPL-3.0-only. Las marcas y contenidos de terceros pertenecen a sus titulares y se
            muestran con fines informativos y de identificación.
          </p>
        </section>

        <section>
          <h2>11. Privacidad</h2>
          <p>
            El tratamiento de datos personales se describe en la <Link to="/privacidad">Política de Privacidad</Link>.
            Al usar el Servicio aceptas dicho tratamiento en los términos allí indicados.
          </p>
        </section>

        <section>
          <h2>12. Limitación de responsabilidad</h2>
          <p>
            En la medida máxima permitida por la ley, Güire no será responsable de daños indirectos, lucro
            cesante, pérdida de datos o daños derivados de servicios de terceros, fuerza mayor, uso indebido del
            Servicio o contenido publicado por otros usuarios. Nada en estos Términos limita los derechos que la
            Ley N.º 29571, Código de Protección y Defensa del Consumidor, reconoce a los consumidores.
          </p>
        </section>

        <section>
          <h2>13. Reclamos y Libro de Reclamaciones</h2>
          <p>
            Ponemos a tu disposición el <Link to="/libro-reclamaciones">Libro de Reclamaciones Virtual</Link> para
            registrar reclamos (disconformidad con el servicio) o quejas (disconformidad con la atención). También
            puedes escribirnos a <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>. Las respuestas se
            emitirán en un plazo máximo de {CLAIM_DEADLINE_TEXT}, conforme al artículo 24.1 de la Ley N.º 29571.
          </p>
          <p>
            Si no quedas conforme con nuestra respuesta, puedes acudir a INDECOPI o a las autoridades de
            protección al consumidor competentes.
          </p>
        </section>

        <section>
          <h2>14. Ley aplicable y jurisdicción</h2>
          <p>
            Estos Términos se rigen por las leyes de la República del Perú. Cualquier controversia se someterá a
            los tribunales de Lima, Perú, sin perjuicio de los fueros y derechos que correspondan a los
            consumidores por su domicilio o por la vía administrativa.
          </p>
        </section>

        <section>
          <h2>15. Cambios y contacto</h2>
          <p>
            Podemos actualizar estos Términos; la versión vigente se publicará en{' '}
            <Link to="/terminos">guire.app/terminos</Link> con su fecha de actualización. El uso continuado del
            Servicio después de una actualización implica su aceptación. Para cualquier consulta escríbenos a{' '}
            <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
          </p>
        </section>
      </article>
    </LegalFrame>
  );
}

/* ------------------------------------------------------------------ */
/* Libro de Reclamaciones Virtual                                      */
/* ------------------------------------------------------------------ */

type DocType = 'DNI' | 'CE' | 'PASAPORTE' | 'RUC';
type ClaimType = 'reclamo' | 'queja';

type ClaimForm = {
  claimType: ClaimType;
  consumerName: string;
  docType: DocType;
  docNumber: string;
  consumerEmail: string;
  consumerPhone: string;
  consumerAddress: string;
  minor: boolean;
  repName: string;
  repDocNumber: string;
  repEmail: string;
  repPhone: string;
  repAddress: string;
  detail: string;
  request: string;
  accepted: boolean;
  website: string;
};

type ClaimReceipt = {
  code: string;
  claimType: ClaimType;
  createdAt: number;
  createdLocal: string;
  consumerName: string;
  docType: DocType;
  docNumber: string;
  consumerEmail: string;
  consumerPhone: string;
  consumerAddress: string;
  minor: boolean;
  repName?: string | null;
  repDocNumber?: string | null;
  repEmail?: string | null;
  repPhone?: string | null;
  repAddress?: string | null;
  service: string;
  amount: string;
  detail: string;
  request: string;
  accepted: boolean;
  email: { sent: boolean; status: string };
};

const EMPTY_CLAIM: ClaimForm = {
  claimType: 'reclamo',
  consumerName: '',
  docType: 'DNI',
  docNumber: '',
  consumerEmail: '',
  consumerPhone: '',
  consumerAddress: '',
  minor: false,
  repName: '',
  repDocNumber: '',
  repEmail: '',
  repPhone: '',
  repAddress: '',
  detail: '',
  request: '',
  accepted: false,
  website: '',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DOC_RE = /^[A-Za-z0-9-]{5,20}$/;
const PHONE_RE = /^[+]?[\d\s().-]{6,30}$/;

function validateClaim(form: ClaimForm): string | null {
  const name = form.consumerName.replace(/\s+/g, ' ').trim();
  if (name.length < 3 || name.length > 150) return 'Ingresa tu nombre completo (entre 3 y 150 caracteres).';
  if (!DOC_RE.test(form.docNumber.trim())) return 'Ingresa un número de documento válido (5 a 20 caracteres, sin espacios).';
  if (!EMAIL_RE.test(form.consumerEmail.trim()) || form.consumerEmail.trim().length > 254) return 'Ingresa un correo electrónico válido.';
  if (!PHONE_RE.test(form.consumerPhone.trim())) return 'Ingresa un teléfono de contacto válido.';
  if (form.consumerAddress.replace(/\s+/g, ' ').trim().length < 5) return 'Ingresa tu domicilio.';
  if (form.minor) {
    if (form.repName.replace(/\s+/g, ' ').trim().length < 3) return 'Ingresa el nombre del padre, madre o representante.';
    if (!DOC_RE.test(form.repDocNumber.trim())) return 'Ingresa un número de documento válido para el padre, madre o representante.';
    if (!EMAIL_RE.test(form.repEmail.trim())) return 'Ingresa un correo electrónico válido para el padre, madre o representante.';
    if (!PHONE_RE.test(form.repPhone.trim())) return 'Ingresa un teléfono de contacto válido para el padre, madre o representante.';
    if (form.repAddress.replace(/\s+/g, ' ').trim().length < 5) return 'Ingresa el domicilio del padre, madre o representante.';
  }
  const detail = form.detail.replace(/\s+/g, ' ').trim();
  if (detail.length < 10) return 'Describe el detalle del reclamo o queja (mínimo 10 caracteres).';
  if (detail.length > 4000) return 'El detalle no puede superar los 4000 caracteres.';
  const request = form.request.replace(/\s+/g, ' ').trim();
  if (request.length < 5) return 'Indica tu pedido concreto (mínimo 5 caracteres).';
  if (request.length > 2000) return 'El pedido concreto no puede superar los 2000 caracteres.';
  if (!form.accepted) return 'Debes declarar que la información es veraz y aceptar los Términos y la Política de Privacidad.';
  return null;
}

function claimMailto(claim: ClaimReceipt): string {
  const subject = `Copia de mi Hoja de Reclamaciones ${claim.code} — Güire`;
  const body = [
    `Hoja de Reclamaciones Virtual N.º ${claim.code}`,
    `Fecha y hora de presentación: ${claim.createdLocal} (hora de Lima, UTC-5)`,
    '',
    `Proveedor: ${LEGAL_PROVIDER.name} — RUC ${LEGAL_PROVIDER.ruc} — ${LEGAL_PROVIDER.tradeName}`,
    `Consumidor: ${claim.consumerName} — ${claim.docType} ${claim.docNumber}`,
    `Domicilio: ${claim.consumerAddress}`,
    `Teléfono: ${claim.consumerPhone} — Correo: ${claim.consumerEmail}`,
    ...(claim.minor ? [
      `Representante: ${claim.repName || ''} — ${claim.repDocNumber || ''}`,
      `Domicilio del representante: ${claim.repAddress || ''}`,
      `Teléfono: ${claim.repPhone || ''} — Correo: ${claim.repEmail || ''}`,
    ] : []),
    '',
    `Bien o servicio: ${claim.service}`,
    `Monto: ${claim.amount}`,
    `Tipo: ${claim.claimType === 'reclamo' ? 'Reclamo (disconformidad con el producto o servicio)' : 'Queja (disconformidad con la atención al público)'}`,
    '',
    `Detalle: ${claim.detail}`,
    `Pedido concreto: ${claim.request}`,
    '',
    'El proveedor responderá en un plazo no mayor a quince (15) días hábiles improrrogables (Ley N.º 29571, art. 24.1).',
  ].join('\n');
  return `mailto:${encodeURIComponent(claim.consumerEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function ClaimsDoc() {
  const { t } = useI18n();
  const [form, setForm] = useState<ClaimForm>(EMPTY_CLAIM);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<ClaimReceipt | null>(null);
  const receiptRef = useRef<HTMLDivElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);

  function set<K extends keyof ClaimForm>(key: K, value: ClaimForm[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  useEffect(() => {
    if (receipt) receiptRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [receipt]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const clientError = validateClaim(form);
    if (clientError) {
      setError(clientError);
      requestAnimationFrame(() => errorRef.current?.focus());
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/legal/claims', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          claimType: form.claimType,
          consumerName: form.consumerName,
          docType: form.docType,
          docNumber: form.docNumber,
          consumerEmail: form.consumerEmail,
          consumerPhone: form.consumerPhone,
          consumerAddress: form.consumerAddress,
          minor: form.minor,
          repName: form.repName,
          repDocNumber: form.repDocNumber,
          repEmail: form.repEmail,
          repPhone: form.repPhone,
          repAddress: form.repAddress,
          detail: form.detail,
          request: form.request,
          accepted: form.accepted,
          website: form.website,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setError(typeof data?.error === 'string' && data.error ? data.error : 'No se pudo registrar la hoja. Inténtalo de nuevo en unos minutos.');
        requestAnimationFrame(() => errorRef.current?.focus());
        return;
      }
      setReceipt(data.claim as ClaimReceipt);
    } catch {
      setError('No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.');
      requestAnimationFrame(() => errorRef.current?.focus());
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setReceipt(null);
    setError(null);
    setForm(EMPTY_CLAIM);
  }

  if (receipt) {
    return (
      <LegalFrame doc="claims" wide>
        <div className="claim-receipt-wrap" ref={receiptRef}>
          <section className="claim-receipt" aria-labelledby="receipt-title">
            <div className="claim-receipt-head">
              <div>
                <div className="kicker">LIBRO DE RECLAMACIONES VIRTUAL</div>
                <h2 id="receipt-title">Hoja de Reclamación</h2>
              </div>
              <div className="claim-code">
                <span>N.º correlativo</span>
                <b>{receipt.code}</b>
              </div>
            </div>

            <p className="claim-receipt-date">
              Fecha y hora de presentación: <b>{receipt.createdLocal} (hora de Lima, UTC-5)</b>
            </p>

            <div className="claim-grid">
              <div>
                <h3>Proveedor</h3>
                <p><b>{LEGAL_PROVIDER.name}</b><br />RUC {LEGAL_PROVIDER.ruc} · {LEGAL_PROVIDER.tradeName}<br />{LEGAL_PROVIDER.address}<br />{SUPPORT_EMAIL}</p>
              </div>
              <div>
                <h3>Consumidor</h3>
                <p><b>{receipt.consumerName}</b><br />{receipt.docType} {receipt.docNumber}<br />{receipt.consumerAddress}<br />Tel. {receipt.consumerPhone} · {receipt.consumerEmail}</p>
              </div>
              {receipt.minor && (
                <div>
                  <h3>Padre, madre o representante</h3>
                  <p><b>{receipt.repName}</b><br />Documento {receipt.repDocNumber}<br />{receipt.repAddress}<br />Tel. {receipt.repPhone} · {receipt.repEmail}</p>
                </div>
              )}
              <div>
                <h3>Bien o servicio contratado</h3>
                <p>{receipt.service}<br />Monto: {receipt.amount}</p>
              </div>
              <div>
                <h3>Tipo de solicitud</h3>
                <p>{receipt.claimType === 'reclamo'
                  ? 'Reclamo: disconformidad con el producto o servicio.'
                  : 'Queja: disconformidad con la atención al público.'}</p>
              </div>
              <div className="claim-wide">
                <h3>Detalle del reclamo o queja</h3>
                <p>{receipt.detail}</p>
              </div>
              <div className="claim-wide">
                <h3>Pedido concreto del consumidor</h3>
                <p>{receipt.request}</p>
              </div>
              <div className="claim-wide">
                <h3>Respuesta del proveedor</h3>
                <p className="claim-pending">
                  Pendiente de respuesta. El proveedor atenderá esta hoja en un plazo no mayor a quince (15) días
                  hábiles improrrogables, conforme al artículo 24.1 de la Ley N.º 29571.
                </p>
              </div>
              <div className="claim-wide">
                <h3>Conformidad y firma del consumidor</h3>
                <p>
                  El consumidor declara que la información consignada es veraz y acepta los Términos y Condiciones
                  y la Política de Privacidad de Güire. La conformidad con el contenido de esta hoja se acredita
                  mediante la aceptación expresa al momento del registro (firma digital sustituta, artículo 5
                  del D.S. N.º 011-2011-PCM).
                </p>
              </div>
            </div>

            {receipt.email?.sent ? (
              <p className="claim-email-status is-ok">Se envió una copia de esta hoja a <b>{receipt.consumerEmail}</b>.</p>
            ) : (
              <p className="claim-email-status">
                No se pudo enviar automáticamente la copia por correo. Imprime o guarda esta hoja en PDF; también
                puedes solicitar una copia escribiendo a <b>{SUPPORT_EMAIL}</b> e indicando el código <b>{receipt.code}</b>.
              </p>
            )}

            <div className="claim-receipt-actions no-print">
              <button type="button" className="btn btn-primary" onClick={() => window.print()}>
                <Printer size={14} /> Imprimir / Guardar PDF
              </button>
              {!receipt.email?.sent && (
                <a className="btn btn-ghost" href={claimMailto(receipt)}>
                  <Mail size={14} /> Enviar copia a mi correo
                </a>
              )}
              <button type="button" className="btn btn-ghost" onClick={reset}>
                Registrar otra hoja
              </button>
            </div>
            <p className="claim-receipt-foot no-print">
              Guarda tu código <b>{receipt.code}</b> para dar seguimiento a tu solicitud.
            </p>
          </section>
        </div>
      </LegalFrame>
    );
  }

  return (
    <LegalFrame doc="claims" wide>
      <div className="claims-intro">
        <div className="claims-notice">
          <div className="claims-notice-badge"><FileText size={18} aria-hidden="true" /> AVISO DEL LIBRO DE RECLAMACIONES VIRTUAL</div>
          <p>
            Conforme a la Ley N.º 29571, Código de Protección y Defensa del Consumidor, y su Reglamento del Libro
            de Reclamaciones (D.S. N.º 011-2011-PCM), ponemos a tu disposición este <b>Libro de Reclamaciones
            Virtual</b>. Registrar una hoja es gratuito y no requiere compra ni pago alguno.
          </p>
          <p>
            <b>Reclamo:</b> disconformidad relacionada con el servicio prestado. <b>Queja:</b> disconformidad con
            la atención recibida. El proveedor responderá en un plazo no mayor a <b>quince (15) días hábiles
            improrrogables</b>.
          </p>
        </div>
        <dl className="legal-dl claims-provider">
          <div><dt>Proveedor</dt><dd>{LEGAL_PROVIDER.name}</dd></div>
          <div><dt>RUC</dt><dd>{LEGAL_PROVIDER.ruc}</dd></div>
          <div><dt>Domicilio</dt><dd>{LEGAL_PROVIDER.address}</dd></div>
          <div><dt>Correo</dt><dd><a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></dd></div>
        </dl>
      </div>

      <form className="claim-form" onSubmit={submit} noValidate>
        <fieldset className="claim-fieldset">
          <legend>1. Tipo de solicitud</legend>
          <div className="claim-type-grid">
            <label className={`claim-type${form.claimType === 'reclamo' ? ' is-on' : ''}`}>
              <input type="radio" name="claimType" value="reclamo" checked={form.claimType === 'reclamo'} onChange={() => set('claimType', 'reclamo')} />
              <span><b>Reclamo</b><small>Disconformidad con el producto o servicio.</small></span>
            </label>
            <label className={`claim-type${form.claimType === 'queja' ? ' is-on' : ''}`}>
              <input type="radio" name="claimType" value="queja" checked={form.claimType === 'queja'} onChange={() => set('claimType', 'queja')} />
              <span><b>Queja</b><small>Disconformidad con la atención al público.</small></span>
            </label>
          </div>
        </fieldset>

        <fieldset className="claim-fieldset">
          <legend>2. Datos del consumidor</legend>
          <div className="claim-two">
            <label className="claim-field claim-span2">
              <span>Nombre completo *</span>
              <input name="consumerName" value={form.consumerName} onChange={(e) => set('consumerName', e.target.value)} maxLength={150} autoComplete="name" required />
            </label>
            <label className="claim-field">
              <span>Tipo de documento *</span>
              <select name="docType" value={form.docType} onChange={(e) => set('docType', e.target.value as DocType)}>
                <option value="DNI">DNI</option>
                <option value="CE">Carné de extranjería</option>
                <option value="PASAPORTE">Pasaporte</option>
                <option value="RUC">RUC</option>
              </select>
            </label>
            <label className="claim-field">
              <span>Número de documento *</span>
              <input name="docNumber" value={form.docNumber} onChange={(e) => set('docNumber', e.target.value)} maxLength={20} inputMode="text" autoComplete="off" required />
            </label>
            <label className="claim-field">
              <span>Teléfono *</span>
              <input name="consumerPhone" value={form.consumerPhone} onChange={(e) => set('consumerPhone', e.target.value)} maxLength={30} inputMode="tel" autoComplete="tel" required />
            </label>
            <label className="claim-field">
              <span>Correo electrónico *</span>
              <input name="consumerEmail" type="email" value={form.consumerEmail} onChange={(e) => set('consumerEmail', e.target.value)} maxLength={254} inputMode="email" autoComplete="email" required />
            </label>
            <label className="claim-field claim-span2">
              <span>Domicilio *</span>
              <input name="consumerAddress" value={form.consumerAddress} onChange={(e) => set('consumerAddress', e.target.value)} maxLength={200} autoComplete="street-address" required />
            </label>
          </div>

          <label className="claim-check">
            <input name="minor" type="checkbox" checked={form.minor} onChange={(e) => set('minor', e.target.checked)} />
            <span>Soy menor de edad</span>
          </label>
          {form.minor && (
            <div className="claim-rep">
              <p className="claim-help">Si el consumidor es menor de edad, completa los datos de su padre, madre o representante:</p>
              <div className="claim-two">
                <label className="claim-field claim-span2">
                  <span>Nombre completo del padre, madre o representante *</span>
                  <input name="repName" value={form.repName} onChange={(e) => set('repName', e.target.value)} maxLength={150} autoComplete="off" required />
                </label>
                <label className="claim-field">
                  <span>Número de documento *</span>
                  <input name="repDocNumber" value={form.repDocNumber} onChange={(e) => set('repDocNumber', e.target.value)} maxLength={20} autoComplete="off" required />
                </label>
                <label className="claim-field">
                  <span>Teléfono *</span>
                  <input name="repPhone" value={form.repPhone} onChange={(e) => set('repPhone', e.target.value)} maxLength={30} inputMode="tel" required />
                </label>
                <label className="claim-field">
                  <span>Correo electrónico *</span>
                  <input name="repEmail" type="email" value={form.repEmail} onChange={(e) => set('repEmail', e.target.value)} maxLength={254} inputMode="email" required />
                </label>
                <label className="claim-field">
                  <span>Domicilio *</span>
                  <input name="repAddress" value={form.repAddress} onChange={(e) => set('repAddress', e.target.value)} maxLength={200} required />
                </label>
              </div>
            </div>
          )}
        </fieldset>

        <fieldset className="claim-fieldset">
          <legend>3. Servicio contratado</legend>
          <dl className="legal-dl claims-service">
            <div><dt>Bien o servicio</dt><dd>{CLAIM_SERVICE}</dd></div>
            <div><dt>Monto</dt><dd>{CLAIM_AMOUNT}</dd></div>
          </dl>
        </fieldset>

        <fieldset className="claim-fieldset">
          <legend>4. Detalle y pedido</legend>
          <label className="claim-field">
            <span>Detalle del reclamo o queja *</span>
            <textarea name="detail" value={form.detail} onChange={(e) => set('detail', e.target.value)} maxLength={4000} rows={6} required placeholder="Describe con claridad lo ocurrido, las fechas y los hechos relevantes." />
            <small className="claim-help">{form.detail.length}/4000 caracteres · mínimo 10</small>
          </label>
          <label className="claim-field">
            <span>Pedido concreto *</span>
            <textarea name="request" value={form.request} onChange={(e) => set('request', e.target.value)} maxLength={2000} rows={3} required placeholder="Indica qué solicitas como solución." />
            <small className="claim-help">{form.request.length}/2000 caracteres · mínimo 5</small>
          </label>
        </fieldset>

        <div className="claim-hp" aria-hidden="true">
          <label>No completar este campo
            <input name="website" tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => set('website', e.target.value)} />
          </label>
        </div>

        <label className="claim-check claim-accept">
          <input name="accepted" type="checkbox" checked={form.accepted} onChange={(e) => set('accepted', e.target.checked)} />
          <span>
            Declaro que la información proporcionada es veraz y acepto los{' '}
            <Link to="/terminos" target="_blank">Términos y Condiciones</Link> y la{' '}
            <Link to="/privacidad" target="_blank">Política de Privacidad</Link>. *
          </span>
        </label>

        {error && (
          <div className="claim-error" role="alert" tabIndex={-1} ref={errorRef}>
            {error}
          </div>
        )}

        <div className="claim-actions">
          <button type="submit" className="btn btn-primary claim-submit" disabled={busy}>
            {busy ? 'Registrando…' : form.claimType === 'reclamo' ? 'Registrar reclamo' : 'Registrar queja'} <ArrowRight size={14} />
          </button>
          <p className="claim-help">
            Al registrar la hoja recibirás un <b>código correlativo</b> y podrás imprimir o guardar tu constancia.
            El proveedor responderá en un plazo máximo de {CLAIM_DEADLINE_TEXT}.
          </p>
        </div>
      </form>
    </LegalFrame>
  );
}

/* ------------------------------------------------------------------ */
/* Soporte                                                             */
/* ------------------------------------------------------------------ */

function SupportDoc() {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(SUPPORT_EMAIL);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch { /* clipboard unavailable */ }
  }
  return (
    <LegalFrame doc="support">
      <article className="legal-doc support-doc">
        <section>
          <h2>¿Cómo podemos ayudarte?</h2>
          <p>
            Güire es un proyecto pequeño e independiente: cada mensaje lo lee directamente su creador. Si tienes
            un problema, una duda sobre tu cuenta o una sugerencia, escríbenos.
          </p>
          <div className="support-card">
            <div className="support-card-main">
              <span className="kicker">CORREO DE SOPORTE</span>
              <a className="support-card-mail" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
              <p>
                Respondemos por orden de llegada. Para el Libro de Reclamaciones el plazo legal de respuesta es de
                quince (15) días hábiles improrrogables.
              </p>
            </div>
            <div className="support-card-actions">
              <a className="btn btn-primary" href={`mailto:${SUPPORT_EMAIL}`}><Mail size={14} /> Escribir correo</a>
              <button type="button" className="btn btn-ghost" onClick={copy}>
                {copied ? <><Check size={14} /> Copiado</> : <><Copy size={14} /> Copiar correo</>}
              </button>
            </div>
          </div>
        </section>

        <section>
          <h2>Para responderte más rápido</h2>
          <ul>
            <li>Indica tu <b>SteamID64</b> o el enlace de tu perfil de Steam.</li>
            <li>Cuéntanos qué aplicación usas (web o escritorio), la <b>versión</b> que aparece en Ajustes y tu idioma.</li>
            <li>Describe los pasos para reproducir el problema y adjunta una captura si es posible.</li>
            <li>No nos envíes tu contraseña de Steam ni datos de tarjetas: nunca los necesitamos.</li>
          </ul>
        </section>

        <section>
          <h2>Otras vías</h2>
          <ul>
            <li><b>Reporte desde la app:</b> en escritorio, Ajustes → Ayuda → «Reportar un problema» (puedes adjuntar una captura).</li>
            <li><b>Libro de Reclamaciones Virtual:</b> <Link to="/libro-reclamaciones">guire.app/libro-reclamaciones</Link> para reclamos o quejas formales.</li>
            <li><b>Privacidad y datos personales:</b> <Link to="/privacidad">Política de Privacidad</Link> · <Link to="/terminos">Términos y Condiciones</Link>.</li>
            <li><b>Código fuente e incidencias:</b> <a href={`${REPO_URL}/issues`} target="_blank" rel="noreferrer">{REPO_URL.replace('https://', '')}</a>.</li>
          </ul>
        </section>

        <section>
          <h2>Estado del servicio</h2>
          <p>
            Durante la beta privada, el sitio está disponible en línea pero el inicio de sesión está limitado a
            las cuentas autorizadas. Si no puedes entrar y crees que deberías tener acceso, escríbenos desde el
            correo asociado a tu cuenta de Steam.
          </p>
        </section>
      </article>
    </LegalFrame>
  );
}

export default function LegalPage({ doc }: { doc: LegalDoc }) {
  if (doc === 'privacy') return <PrivacyDoc />;
  if (doc === 'terms') return <TermsDoc />;
  if (doc === 'claims') return <ClaimsDoc />;
  return <SupportDoc />;
}
