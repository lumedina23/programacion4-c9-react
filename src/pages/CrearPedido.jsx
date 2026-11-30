import { useEffect, useState } from 'react'
import axios from 'axios'
import { Alert, Badge, Button, Card, Col, Container, Form, Row, Spinner } from 'react-bootstrap'
import { Link, useSearchParams } from 'react-router-dom'
import Swal from 'sweetalert2'
import ConSombra from '../components/ConSombra.jsx'
import TituloPagina from '../components/TituloPagina.jsx'
import { PROFESIONALES } from '../data/profesionales.js'
import { iniciales } from '../utils/formato.js'
import { guardarPedido } from '../utils/sesion.js'

const API_URL = import.meta.env.VITE_API_URL

const MAX_DESCRIPCION = 200

const PEDIDO_VACIO = { direccion: '', fechaSolicitada: '', descripcion: '' }

function validar(pedido) {
  const errores = {}

  if (!pedido.direccion.trim()) {
    errores.direccion = 'Ingresá la dirección donde se hará el trabajo.'
  }

  if (!pedido.fechaSolicitada) {
    errores.fechaSolicitada = 'Elegí una fecha y hora.'
  } else if (new Date(pedido.fechaSolicitada) <= new Date()) {
    errores.fechaSolicitada = 'La fecha tiene que ser posterior a este momento.'
  }

  if (!pedido.descripcion.trim()) {
    errores.descripcion = 'Contale al profesional qué necesitás.'
  }

  return errores
}

// Aviso debajo de la fecha, según lo que respondió la API de feriados.
// Si la API no responde, el formulario se puede enviar igual: solo se avisa que no se pudo consultar.
function AvisoFeriado({ cargando, error, feriado }) {
  if (cargando) {
    return (
      <Form.Text className="d-block">
        <Spinner animation="border" size="sm" className="me-1" />Consultando feriados...
      </Form.Text>
    )
  }

  if (error) {
    return (
      <Form.Text className="d-block">
        <i className="bi bi-wifi-off me-1"></i>No pudimos consultar si la fecha es feriado.
      </Form.Text>
    )
  }

  if (!feriado) {
    return null
  }

  // Con el estilo de OfiGO: borde azul, fondo amarillo suave y sombra dura azul
  const [, mes, dia] = feriado.fecha.split('-')
  return (
    <ConSombra color="primary" className="mt-2">
      <div
        role="alert"
        className="bg-warning-subtle border border-2 border-primary rounded-3 d-flex align-items-center gap-3 px-3 py-2"
      >
        <div className="bg-white text-primary border border-2 border-primary rounded-circle p-2 lh-1 flex-shrink-0">
          <i className="bi bi-calendar-x fs-5"></i>
        </div>
        <div className="small">
          <p className="fw-bolder text-primary-emphasis mb-0">
            El {dia}/{mes} es feriado: {feriado.nombre}
          </p>
          <p className="fw-semibold mb-0">El profesional puede no estar disponible o cobrar un recargo.</p>
        </div>
      </div>
    </ConSombra>
  )
}

// Fecha de hoy como "2026-11-27", para comparar con las fechas que manda la API
function fechaDeHoy() {
  const hoy = new Date()
  const mes = String(hoy.getMonth() + 1).padStart(2, '0')
  const dia = String(hoy.getDate()).padStart(2, '0')
  return `${hoy.getFullYear()}-${mes}-${dia}`
}

// Muestra los próximos 3 feriados que trajo la API, para tenerlos en cuenta al elegir la fecha
function ProximosFeriados({ feriados }) {
  const hoy = fechaDeHoy()
  const proximos = feriados.filter((feriado) => feriado.fecha >= hoy).slice(0, 3)

  if (proximos.length === 0) {
    return null
  }

  return (
    <div className="mt-2">
      <p className="small fw-bold text-secondary mb-1">
        <i className="bi bi-calendar-event me-1"></i>Próximos feriados
      </p>
      <ul className="list-unstyled small mb-0">
        {proximos.map((feriado) => {
          const [, mes, dia] = feriado.fecha.split('-')
          return (
            <li key={feriado.fecha + feriado.nombre} className="d-flex align-items-center gap-2 mb-1">
              <Badge bg="primary-subtle" text="primary-emphasis" className="fw-bold">{dia}/{mes}</Badge>
              <span>{feriado.nombre}</span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

// Se muestra en lugar del formulario cuando el pedido ya se guardó
function PedidoEnviado({ profesional, alHacerOtro }) {
  return (
    <Card className="border-0 shadow-sm rounded-4 text-center">
      <Card.Body className="p-4 p-md-5">
        <div className="bg-success-subtle text-success-emphasis rounded-circle d-inline-block p-3 lh-1 mb-3">
          <i className="bi bi-check-lg fs-2"></i>
        </div>
        <h2 className="h4 fw-bold">¡Pedido enviado!</h2>
        <p className="text-secondary">
          {profesional.nombre} va a recibir tu pedido. Podés seguir su estado desde Mis pedidos.
        </p>
        <div className="d-flex flex-column flex-sm-row justify-content-center gap-2 mt-4">
          <Button as={Link} to="/historial" variant="primary" className="rounded-pill px-4">
            Ver mis pedidos
          </Button>
          <Button variant="outline-primary" className="rounded-pill px-4" onClick={alHacerOtro}>
            Hacer otro pedido
          </Button>
        </div>
      </Card.Body>
    </Card>
  )
}

function CrearPedido({ usuario }) {
  // Se llega desde el perfil del profesional: /crear-pedido?profesional=3
  const [parametros] = useSearchParams()
  const profesional = PROFESIONALES.find((p) => String(p.id) === parametros.get('profesional'))

  const [pedido, setPedido] = useState(PEDIDO_VACIO)
  const [errores, setErrores] = useState({})
  const [enviado, setEnviado] = useState(false)

  // Respuesta de la API pública: de qué año son los feriados, la lista y si hubo un error
  const [consultaFeriados, setConsultaFeriados] = useState({ anio: null, feriados: [], error: false })

  // Año de la fecha elegida (o el año actual si todavía no eligió ninguna)
  const anio = pedido.fechaSolicitada ? Number(pedido.fechaSolicitada.slice(0, 4)) : new Date().getFullYear()

  // Pide los feriados a la API al abrir la página, y de nuevo solo si el cliente elige una fecha de otro año.
  // "ignorar" evita guardar una respuesta vieja si el año cambió antes de que la API contestara.
  useEffect(() => {
    let ignorar = false

    // La API devuelve los feriados del año: [{ fecha: '2026-10-12', tipo: 'trasladable', nombre: '...' }, ...]
    axios
      .get(`${API_URL}/${anio}`)
      .then((respuesta) => {
        if (!ignorar) setConsultaFeriados({ anio, feriados: respuesta.data, error: false })
      })
      .catch(() => {
        if (ignorar) return
        setConsultaFeriados({ anio, feriados: [], error: true })

        // Si la API falla, SweetAlert avisa al usuario. El pedido se puede enviar igual.
        Swal.fire({
          icon: 'error',
          title: 'No pudimos consultar los feriados',
          text: 'Podés enviar el pedido igual, pero no vamos a poder avisarte si la fecha elegida es feriado.',
          confirmButtonText: 'Entendido',
          buttonsStyling: false,
          customClass: { confirmButton: 'btn btn-primary rounded-pill px-4' },
        })
      })

    return () => {
      ignorar = true
    }
  }, [anio])

  // Mientras la respuesta guardada no sea del año elegido, la API todavía está contestando
  const cargandoFeriados = consultaFeriados.anio !== anio

  // La fecha del formulario viene como "2026-10-12T15:30": se compara solo el día
  const feriadoElegido = cargandoFeriados
    ? undefined
    : consultaFeriados.feriados.find((feriado) => feriado.fecha === pedido.fechaSolicitada.slice(0, 10))

  function cambiarCampo(evento) {
    const { name, value } = evento.target
    setPedido({ ...pedido, [name]: value })
    setErrores({ ...errores, [name]: undefined })
  }

  async function enviar(evento) {
    evento.preventDefault()
    const nuevosErrores = validar(pedido)
    setErrores(nuevosErrores)

    if (Object.keys(nuevosErrores).length > 0) {
      return
    }

    // Si la fecha es feriado, SweetAlert pregunta si se quiere enviar igual o cambiar la fecha
    if (feriadoElegido) {
      const [, mes, dia] = feriadoElegido.fecha.split('-')
      const respuesta = await Swal.fire({
        icon: 'warning',
        title: 'La fecha elegida es feriado',
        text: `El ${dia}/${mes} es ${feriadoElegido.nombre}. El profesional puede no estar disponible o cobrar un recargo. ¿Querés enviar el pedido igual?`,
        showCancelButton: true,
        confirmButtonText: 'Sí, enviar',
        cancelButtonText: 'Cambiar fecha',
        reverseButtons: true,
        // Botones con clases de Bootstrap, para que se vean como el resto de OfiGO
        buttonsStyling: false,
        customClass: {
          confirmButton: 'btn btn-primary rounded-pill px-4 mx-1',
          cancelButton: 'btn btn-outline-secondary rounded-pill px-4 mx-1',
        },
      })

      if (!respuesta.isConfirmed) {
        return
      }
    }

    // Mismos datos que usa el panel del trabajador para contar los pendientes
    guardarPedido({
      profesionalId: profesional.id,
      profesionalNombre: profesional.nombre,
      oficio: profesional.oficio,
      cliente: usuario ? usuario.nombre : 'Invitado',
      direccion: pedido.direccion.trim(),
      fechaSolicitada: pedido.fechaSolicitada,
      descripcion: pedido.descripcion.trim(),
      estado: 'Pendiente',
    })
    setPedido(PEDIDO_VACIO)
    setEnviado(true)

    // Aviso chico arriba a la derecha que se cierra solo
    Swal.fire({
      toast: true,
      position: 'top-end',
      icon: 'success',
      title: `¡Pedido enviado a ${profesional.nombre}!`,
      showConfirmButton: false,
      timer: 3000,
      timerProgressBar: true,
    })
  }

  // Sin profesional no se puede armar el pedido: se manda a elegir uno
  if (!profesional) {
    return (
      <Container className="py-5">
        <TituloPagina titulo="Pedir servicio · OfiGO" />
        <Row className="justify-content-center">
          <Col sm={11} md={8} lg={6}>
            <Alert variant="warning" className="d-flex flex-column flex-sm-row align-items-sm-center gap-3">
              <i className="bi bi-person-exclamation fs-3"></i>
              <div className="flex-grow-1">
                <Alert.Heading as="h1" className="h6 fw-bold">Primero elegí un profesional</Alert.Heading>
                <p className="mb-0">Para pedir un servicio, entrá al perfil de un profesional y tocá Contratar.</p>
              </div>
              <Button as={Link} to="/oficios" variant="dark" className="rounded-pill px-4">
                Buscar
              </Button>
            </Alert>
          </Col>
        </Row>
      </Container>
    )
  }

  return (
    <Container className="py-5">
      <TituloPagina titulo={`Pedir servicio a ${profesional.nombre} · OfiGO`} />
      <Row className="justify-content-center">
        <Col sm={11} md={8} lg={6}>
          <Link
            to={`/profesional/${profesional.id}`}
            className="d-inline-flex align-items-center gap-1 text-decoration-none fw-semibold mb-3"
          >
            <i className="bi bi-arrow-left"></i>Volver al perfil
          </Link>

          <section className="mb-4">
            <Badge bg="warning" text="dark" pill className="mb-2 px-3 py-2">Nueva solicitud</Badge>
            <h1 className="h3 fw-bold">Pedir servicio</h1>
            <p className="text-secondary mb-0">Completá los datos para enviar tu pedido al profesional.</p>
          </section>

          {/* A quién se le pide el servicio */}
          <Card className="border-0 shadow-sm rounded-4 mb-3">
            <Card.Body className="d-flex align-items-center gap-3">
              <div className="bg-primary text-white fw-bold rounded-circle p-3 lh-1">
                {iniciales(profesional.nombre)}
              </div>
              <div>
                <p className="fw-bold mb-0">{profesional.nombre}</p>
                <p className="text-secondary small mb-0">
                  {profesional.oficio} · <i className="bi bi-geo-alt"></i> {profesional.zona}
                </p>
              </div>
            </Card.Body>
          </Card>

          {enviado ? (
            <PedidoEnviado profesional={profesional} alHacerOtro={() => setEnviado(false)} />
          ) : (
            <Card className="border-0 shadow-sm rounded-4">
              <Card.Body className="p-4">
                <Form noValidate onSubmit={enviar}>
                  <Form.Group className="mb-3" controlId="direccion">
                    <Form.Label className="small fw-bold">Dirección donde se realizará el trabajo</Form.Label>
                    <Form.Control
                      type="text"
                      name="direccion"
                      placeholder="Ej: Av. Siempre Viva 742, San Miguel de Tucumán"
                      value={pedido.direccion}
                      onChange={cambiarCampo}
                      isInvalid={!!errores.direccion}
                    />
                    <Form.Control.Feedback type="invalid">{errores.direccion}</Form.Control.Feedback>
                  </Form.Group>

                  <Form.Group className="mb-3" controlId="fechaSolicitada">
                    <Form.Label className="small fw-bold">Fecha y hora deseada</Form.Label>
                    <Form.Control
                      type="datetime-local"
                      name="fechaSolicitada"
                      value={pedido.fechaSolicitada}
                      onChange={cambiarCampo}
                      isInvalid={!!errores.fechaSolicitada}
                    />
                    <Form.Control.Feedback type="invalid">{errores.fechaSolicitada}</Form.Control.Feedback>
                    <AvisoFeriado cargando={cargandoFeriados} error={consultaFeriados.error} feriado={feriadoElegido} />
                    {!cargandoFeriados && !consultaFeriados.error && (
                      <ProximosFeriados feriados={consultaFeriados.feriados} />
                    )}
                  </Form.Group>

                  <Form.Group className="mb-4" controlId="descripcion">
                    <Form.Label className="small fw-bold">Describí el problema o trabajo a realizar</Form.Label>
                    <Form.Control
                      as="textarea"
                      rows={4}
                      name="descripcion"
                      maxLength={MAX_DESCRIPCION}
                      placeholder="Ej: Se rompió una canilla en la cocina y pierde agua constantemente."
                      value={pedido.descripcion}
                      onChange={cambiarCampo}
                      isInvalid={!!errores.descripcion}
                    />
                    <div className="d-flex justify-content-between mt-1">
                      <Form.Control.Feedback type="invalid" className="d-block">{errores.descripcion}</Form.Control.Feedback>
                      <Form.Text className="ms-auto text-nowrap">
                        {pedido.descripcion.length} / {MAX_DESCRIPCION}
                      </Form.Text>
                    </div>
                  </Form.Group>

                  <Button type="submit" variant="primary" className="w-100 py-2 fw-semibold rounded-pill">
                    <i className="bi bi-send me-2"></i>Enviar pedido
                  </Button>
                </Form>
              </Card.Body>
            </Card>
          )}
        </Col>
      </Row>
    </Container>
  )
}

export default CrearPedido
