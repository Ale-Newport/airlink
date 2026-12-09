import type { LegalDocument } from './types.js';

const UPDATED = '2026-12-09';
const EMAIL = 'airlinkapp.support@gmail.com';

export const termsEs: LegalDocument = {
  id: 'terms',
  lang: 'es',
  title: 'Condiciones de uso',
  summary:
    'Las normas para usar AirLink. No se tolera ningún contenido ofensivo ni comportamiento abusivo, y debes aceptar estas condiciones antes de hablar o jugar con nadie.',
  updated: UPDATED,
  sections: [
    {
      heading: '1. Quiénes somos y qué cubren estas condiciones',
      body: [
        `AirLink lo desarrolla Alejandro Newport Diaz, desarrollador independiente («nosotros»). Puedes escribirnos a [${EMAIL}](mailto:${EMAIL}).`,
        'Estas Condiciones de uso (las «Condiciones») son un acuerdo entre tú y nosotros sobre el uso de la app AirLink y de su web. Complementan el Contrato de Licencia de Usuario Final de Aplicaciones con Licencia de Apple, que también se aplica cuando descargas AirLink del App Store. Si ambos se contradicen en algo propio de las normas de la comunidad de AirLink, prevalecen estas Condiciones.',
        'Debes aceptar estas Condiciones antes de usar las funciones sociales de AirLink: encontrar personas cercanas, chatear, compartir archivos, ver vídeos juntos o jugar con otra persona. Si no estás de acuerdo, no uses esas funciones.',
      ],
    },
    {
      heading: '2. Quién puede usar AirLink',
      body: [
        'Debes tener al menos 13 años. Si eres menor de edad en tu país, solo puedes usar AirLink con el permiso de tu madre, padre o tutor, que acepta estas Condiciones en tu nombre.',
        'No puedes usar AirLink si te hemos suspendido o expulsado, o si la ley aplicable te lo impide.',
      ],
    },
    {
      heading: '3. Cómo funciona AirLink y qué significa para ti',
      body: [
        'AirLink conecta tu dispositivo directamente con dispositivos cercanos, por Bluetooth y Wi-Fi, sin servidor. Tus mensajes, fotos, notas de voz, archivos y jugadas viajan cifrados de extremo a extremo a la persona que eliges, y nunca recibimos una copia.',
        'Tu nombre visible se emite a los usuarios de AirLink cercanos para que puedan encontrarte. Elige un nombre que no te importe que vean desconocidos cerca de ti.',
        'Como no podemos ver tus conversaciones, confiamos en que nos denuncies lo que incumpla estas Condiciones. Cuando nos envías una denuncia, solo recibimos lo que contiene (consulta la Política de privacidad).',
      ],
    },
    {
      heading: '4. Tolerancia cero: contenido y conductas prohibidas',
      body: [
        'No se tolera ningún contenido ofensivo ni usuario abusivo. No puedes usar AirLink para enviar, compartir, mostrar o fomentar:',
        '- acoso, intimidación o contacto no deseado reiterado, incluido seguir contactando con alguien que te ha pedido que pares;',
        '- amenazas de violencia o daño, o contenido que incite a autolesionarse o al suicidio;',
        '- discurso de odio: contenido que ataque o menosprecie a personas por su raza, origen étnico o nacional, religión, discapacidad, sexo, identidad de género, orientación sexual, edad o cualquier rasgo similar;',
        '- contenido sexual, desnudos, proposiciones sexuales o cualquier contenido sexual que implique a menores (que denunciamos a las autoridades);',
        '- spam, envíos masivos, estafas o suplantación de otra persona;',
        '- contenido o actividad ilegal, que vulnere derechos de terceros (incluidos derechos de autor y privacidad) o que difunda datos personales de alguien sin su consentimiento;',
        '- nombres visibles que contengan cualquiera de lo anterior o que sean ofensivos.',
        'No puedes intentar eludir un bloqueo, una suspensión o el filtro de contenido, por ejemplo creando una identidad nueva, cambiando de nombre o disfrazando palabras.',
        'No puedes interferir con AirLink ni con los dispositivos de otras personas: nada de clientes modificados, datos malformados, intentos de romper el cifrado o la verificación de emparejamiento, ni uso automatizado.',
      ],
    },
    {
      heading: '5. Filtrado, denuncias y bloqueo',
      body: [
        'AirLink filtra el texto en tu dispositivo. Los mensajes, nombres y textos de juegos con lenguaje abusivo, amenazas, discurso de odio o contenido sexual no se envían, y la misma comprobación oculta ese contenido cuando llega de otra persona. El filtro no puede entenderlo todo; por eso existen las denuncias y el bloqueo.',
        'Puedes denunciar un mensaje o a una persona desde la conversación, su perfil, una partida o la lista de personas cercanas. Una denuncia incluye una categoría, lo que quieras añadir y el contenido denunciado.',
        'Puedes bloquear a cualquiera en cualquier momento. El bloqueo es inmediato en tu dispositivo: sus mensajes desaparecen de tu pantalla, ya no puede conectarse contigo, escribirte, invitarte a partidas ni verte disponible, y el bloqueo se mantiene al cerrar la app o reiniciar el dispositivo. Cuando bloqueas a alguien también se nos notifica, para poder investigar el abuso.',
        'Si tu dispositivo no tiene conexión a internet, la denuncia se guarda de forma segura en él y se envía automáticamente la próxima vez que AirLink esté abierto con conexión. La app siempre indica si una denuncia está pendiente o si ya la hemos recibido.',
      ],
    },
    {
      heading: '6. Qué hacemos con las denuncias y nuestro compromiso de 24 horas',
      body: [
        'Revisamos cada denuncia en un plazo máximo de 24 horas desde que la recibimos. Podemos retirar a un usuario de AirLink, suspendiendo o expulsando de forma permanente su identidad, cuando incumple estas Condiciones.',
        'Una suspensión o expulsión se comunica a todas las instalaciones de AirLink la próxima vez que se conectan a internet. Una identidad suspendida o expulsada no puede usar las funciones sociales y los demás dispositivos rechazan conectarse con ella.',
        'El contenido que envías solo existe en tu dispositivo y en el de la persona destinataria, así que no podemos borrarlo del teléfono de otra persona. Lo que sí podemos retirar, y retiramos, es al remitente: su acceso a AirLink.',
        'Si un contenido sugiere un riesgo para la vida o la seguridad de alguien, o implica la explotación sexual de un menor, podemos comunicarlo a las autoridades competentes.',
      ],
    },
    {
      heading: '7. Consecuencias del incumplimiento',
      body: [
        'Según la gravedad, podemos: avisarte; suspender tu identidad durante un tiempo; expulsarla de forma permanente; y denunciar el contenido ilegal ante las autoridades. Un incumplimiento grave, como amenazas, discurso de odio o contenido sexual con menores, supone la expulsión permanente inmediata.',
        'Si crees que una decisión es errónea, escríbenos con la referencia de la denuncia o tu ID de AirLink (en Ajustes → Gestión de datos) y la revisaremos.',
      ],
    },
    {
      heading: '8. Tu contenido y tus responsabilidades',
      body: [
        'Conservas los derechos sobre lo que envías. Eres responsable de ello y confirmas que tienes derecho a compartirlo.',
        'Eres responsable de las personas con las que decides conectarte. Comprueba el código de seis cifras la primera vez y no te conectes con personas en las que no confíes.',
      ],
    },
    {
      heading: '9. La app y su código fuente',
      body: [
        'El código fuente de AirLink se publica con licencia MIT. Esa licencia cubre el código; estas Condiciones cubren el uso de la app y de la comunidad. El nombre «AirLink» y su icono no se licencian para que otros los usen de forma que parezca que son nosotros.',
      ],
    },
    {
      heading: '10. Servicios opcionales',
      body: [
        'Si los activas en Ajustes, AirLink envía analítica de uso anónima e informes de fallos para ayudarnos a mejorarla. Ambos están desactivados salvo que los actives y puedes desactivarlos en cualquier momento. Los detalles están en la Política de privacidad.',
      ],
    },
    {
      heading: '11. Sin garantía y límites de responsabilidad',
      body: [
        'AirLink se ofrece «tal cual». Las condiciones de radio, los demás dispositivos y el sistema operativo escapan a nuestro control, así que no podemos garantizar que una conexión funcione siempre, que llegue cada mensaje ni que el filtro lo detecte todo.',
        'En la medida en que la ley lo permita, no respondemos de daños indirectos ni del contenido enviado por otros usuarios. Nada en estas Condiciones limita la responsabilidad que la ley no permite limitar ni tus derechos legales como consumidor.',
      ],
    },
    {
      heading: '12. Fin del uso',
      body: [
        'Puedes dejar de usar AirLink cuando quieras y borrar tus datos en Ajustes → Gestión de datos o eliminando la app. Podemos suspender o terminar tu acceso si incumples estas Condiciones.',
      ],
    },
    {
      heading: '13. Cambios en estas Condiciones',
      body: [
        'Cuando cambiemos estas Condiciones de forma relevante, cambiará la fecha de versión y AirLink te pedirá que aceptes la nueva antes de volver a usar las funciones sociales. Las versiones anteriores figuran en el historial de cambios de nuestra web.',
      ],
    },
    {
      heading: '14. Ley aplicable y contacto',
      body: [
        'Estas Condiciones se rigen por la ley del lugar de residencia del desarrollador, sin privarte de la protección de las normas imperativas de consumo de tu país de residencia, cuyos tribunales también puedes utilizar.',
        `Preguntas, recursos o notificaciones legales: [${EMAIL}](mailto:${EMAIL}).`,
      ],
    },
  ],
};

export const communityEs: LegalDocument = {
  id: 'community',
  lang: 'es',
  title: 'Normas de la comunidad',
  summary: 'AirLink es para personas que están cerca. Trátalas como lo harías cara a cara.',
  updated: UPDATED,
  sections: [
    {
      heading: 'Sé alguien con quien da gusto sentarse al lado',
      body: [
        'AirLink te conecta con personas que están físicamente cerca de ti: en el mismo avión, tren, campamento o aula. Estas normas forman parte de las Condiciones de uso, y saltártelas puede suponer una suspensión o una expulsión.',
      ],
    },
    {
      heading: 'Nunca está permitido',
      body: [
        '- Acosar o intimidar, incluido escribir a alguien que te ha pedido que pares.',
        '- El discurso de odio contra cualquier grupo de personas.',
        '- Las amenazas, la violencia o animar a alguien a hacerse daño.',
        '- El contenido sexual, los desnudos o las proposiciones sexuales. Cualquier cosa sexual que implique a un menor se denuncia a las autoridades.',
        '- El spam, los envíos masivos, las estafas y hacerse pasar por otra persona.',
        '- Compartir información o fotos privadas de alguien sin su consentimiento.',
        '- Los nombres visibles ofensivos.',
        '- Eludir un bloqueo, una suspensión o el filtro.',
      ],
    },
    {
      heading: 'Si algo va mal',
      body: [
        '- Bloquea: desde un mensaje, una conversación, una partida o la lista de cercanos. Es inmediato y permanente hasta que lo deshagas en Ajustes → Usuarios bloqueados.',
        '- Denuncia: cuéntanos qué ha pasado. Revisamos las denuncias en menos de 24 horas desde que nos llegan. Sin internet, la denuncia espera en tu teléfono y se envía en cuanto vuelves a tener conexión; la app te indica en qué estado está.',
        '- Si estás en peligro, contacta primero con los servicios de emergencia.',
      ],
    },
    {
      heading: 'Qué pasa con quien incumple las normas',
      body: [
        'Un aviso, una suspensión temporal o una expulsión permanente, según lo ocurrido. Todos los dispositivos AirLink rechazan una identidad suspendida una vez que se han conectado a internet.',
      ],
    },
  ],
};

export const privacyEs: LegalDocument = {
  id: 'privacy',
  lang: 'es',
  title: 'Política de privacidad',
  summary:
    'AirLink no tiene cuentas ni servidores para tus conversaciones. Lo que envías va directamente a la persona que eliges. Solo recibimos datos cuando denuncias o bloqueas a alguien y, si los activas, analítica anónima e informes de fallos.',
  updated: UPDATED,
  sections: [
    {
      heading: '1. Responsable',
      body: [
        `El responsable de los datos personales descritos aquí es Alejandro Newport Diaz, desarrollador de AirLink. Contacto: [${EMAIL}](mailto:${EMAIL}).`,
      ],
    },
    {
      heading: '2. Lo que se queda en tu dispositivo',
      body: [
        'Esto se guarda solo en tu dispositivo y nunca se nos envía:',
        '- tu nombre visible y el color de tu avatar;',
        '- tu clave de identidad, guardada en el llavero de iOS, de la que se deriva tu ID de AirLink;',
        '- tus mensajes, fotos, notas de voz y archivos, tu lista de amigos, historial de partidas, usuarios bloqueados, denuncias pendientes y ajustes.',
        'Al eliminar la app, o con Ajustes → Gestión de datos → Borrar datos locales, se eliminan. iOS puede conservar elementos del llavero tras borrar la app; Borrar datos locales también elimina la clave de identidad.',
      ],
    },
    {
      heading: '3. Lo que llega a las personas cercanas',
      body: [
        '- Tu nombre visible y un identificador aleatorio que cambia cada vez que se abre la app se emiten por Bluetooth y la red local para que los usuarios de AirLink cercanos puedan encontrarte.',
        '- Cuando te conectas con alguien, intercambiáis el ID de AirLink, la clave pública, el nombre visible y la versión de la app, y todo lo que le envías (mensajes, fotos, notas de voz, archivos, jugadas) va directamente a su dispositivo, cifrado de extremo a extremo. No intervenimos ni recibimos copia.',
      ],
    },
    {
      heading: '4. Denuncias y bloqueos (se nos envían)',
      body: [
        'Cuando denuncias o bloqueas a alguien, AirLink envía a nuestro servicio de moderación: una referencia; la categoría; lo que escribas; el contenido denunciado (por ejemplo, el texto del mensaje); el ID de AirLink y el nombre visible de la persona denunciada; tu ID de AirLink y tu clave pública, con una firma que demuestra que la denuncia sale de tu dispositivo; la versión de la app y la plataforma; y la hora.',
        'Usamos estos datos solo para mantener AirLink segura: revisar la denuncia, suspender o expulsar a quien incumpla las Condiciones de uso, atender recursos y, cuando la ley lo exija o alguien esté en peligro, informar a las autoridades. La base jurídica es nuestro interés legítimo en ofrecer, y nuestra obligación de ofrecer, un servicio seguro.',
        'El contenido de la denuncia (tu descripción y el texto denunciado) se borra 180 días después de cerrarla. El registro de una decisión (el ID de AirLink afectado, la decisión y su fecha) se conserva mientras la suspensión o expulsión esté vigente y un año después, para poder reconocer abusos reiterados.',
        'Si tu dispositivo no tiene conexión, la denuncia se guarda en él y se envía cuando vuelva a tenerla. No guardamos la dirección IP desde la que llega una denuncia. Para las denuncias enviadas desde el formulario de la web se conserva durante 24 horas un resumen cifrado (hash con sal) de esa dirección para limitar abusos, y después se borra.',
        'Las denuncias enviadas desde el formulario web pueden incluir un correo electrónico que decidas darnos, usado solo para responderte.',
      ],
    },
    {
      heading: '5. La lista de identidades suspendidas',
      body: [
        'Con conexión, AirLink descarga de nuestro servicio de moderación una lista firmada de IDs de AirLink suspendidos o expulsados, para que tu dispositivo los rechace. La petición no lleva más datos personales que cualquier petición por internet.',
      ],
    },
    {
      heading: '6. Analítica opcional (desactivada salvo que la actives)',
      body: [
        'Si activas «Compartir analítica de uso», AirLink envía a PostHog, nuestro proveedor de analítica, eventos anónimos sobre el uso de la app: qué pantallas y funciones se abren, qué partidas se empiezan y terminan, si las conexiones funcionan y cuánto tardan las cosas, junto con un identificador aleatorio de instalación, la versión de la app, la versión de iOS, el modelo de dispositivo y el idioma.',
        'La analítica nunca incluye tu nombre, tu ID de AirLink, los nombres de las personas que conoces, el contenido de lo que envías, denuncias, contactos, identificadores Bluetooth ni tu ubicación. La grabación de sesiones y la captura automática de lo que escribes están desactivadas, y se pide al proveedor que no deduzca la ubicación a partir de tu IP.',
        'La base jurídica es tu consentimiento, que puedes retirar en cualquier momento en Ajustes → Privacidad; al desactivarlo deja de enviarse al instante y se reinicia el identificador aleatorio. Los eventos se conservan un máximo de 12 meses.',
      ],
    },
    {
      heading: '7. Informes de fallos opcionales (desactivados salvo que los actives)',
      body: [
        'Si activas «Compartir informes de fallos», AirLink envía a Sentry, nuestro proveedor de monitorización de errores, informes técnicos cuando la app se cierra, se bloquea o encuentra un error: el error y en qué parte del código ocurrió, el modelo de dispositivo, la versión de iOS y de la app, el estado de memoria y batería y un rastro de eventos recientes sin contenido.',
        'Los informes de fallos nunca incluyen tus mensajes, nombres, IDs de AirLink, denuncias, fotos ni capturas de la app. La base jurídica es tu consentimiento, que puedes retirar en Ajustes → Privacidad. Se conservan un máximo de 90 días.',
      ],
    },
    {
      heading: '8. Permisos',
      body: [
        '- Bluetooth y red local: para encontrar dispositivos cercanos y comunicarse con ellos.',
        '- Cámara: para escanear el código QR de un amigo y hacer fotos que decidas enviar.',
        '- Micrófono: para grabar notas de voz que decidas enviar.',
        '- Fotos: para elegir fotos que decidas enviar.',
        '- Notificaciones: para avisarte de mensajes e invitaciones nuevas.',
        'Cada permiso se pide solo cuando hace falta y puede cambiarse en los Ajustes de iOS. AirLink no usa tu ubicación.',
      ],
    },
    {
      heading: '9. Quién trata datos por nosotros',
      body: [
        '- Supabase (servicio de moderación: denuncias, decisiones, lista de suspensiones), alojado en la Unión Europea.',
        '- PostHog (analítica opcional), nube de la UE.',
        '- Sentry (informes de fallos opcionales), región de datos de la UE.',
        'Solo tratan datos siguiendo nuestras instrucciones. Los avisos que recibimos sobre denuncias nuevas contienen solo la referencia y la categoría, nunca su contenido. No vendemos datos personales, no mostramos anuncios ni te rastreamos en otras apps o webs.',
      ],
    },
    {
      heading: '10. Tus derechos',
      body: [
        'Puedes pedirnos acceder, rectificar o suprimir los datos personales que tengamos sobre ti, limitar u oponerte a su uso, u obtener una copia, y puedes retirar tu consentimiento en cualquier momento. Como no hay cuentas, incluye tu ID de AirLink (Ajustes → Gestión de datos) o la referencia de tu denuncia para que podamos encontrarlos.',
        `Escribe a [${EMAIL}](mailto:${EMAIL}); respondemos en el plazo de un mes. También puedes reclamar ante tu autoridad de protección de datos (en España, la AEPD).`,
      ],
    },
    {
      heading: '11. Menores',
      body: [
        'AirLink no está dirigida a menores de 13 años y no recogemos sus datos a sabiendas. Si crees que un menor nos ha enviado una denuncia u otros datos, contacta con nosotros y los borraremos.',
      ],
    },
    {
      heading: '12. Seguridad',
      body: [
        'Las conexiones entre dispositivos usan cifrado moderno de extremo a extremo, y el primer encuentro se confirma con un código de seis cifras o un código QR. Las denuncias viajan por HTTPS y se guardan con acceso limitado al desarrollador.',
      ],
    },
    {
      heading: '13. Cambios',
      body: [
        'Si esta política cambia, cambia la fecha de arriba y la app te avisa de cualquier cambio importante. Esta política describe siempre lo que hace la versión actual de la app.',
      ],
    },
  ],
};
