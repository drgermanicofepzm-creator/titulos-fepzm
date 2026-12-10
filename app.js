/* Consulta de grupos · Títulos de Suficiencia · FEPZM
   Lee datos.json y filtra en el navegador. Sin librerías externas. */
(function () {
  "use strict";

  var POR_PAGINA = 20;
  var ORDEN_DIAS = { L: 0, M: 1, Mi: 2, J: 3, V: 4, S: 5 };

  var el = {
    busqueda: document.getElementById("busqueda"),
    limpiar: document.getElementById("limpiar"),
    grupo: document.getElementById("filtro-grupo"),
    dia: document.getElementById("filtro-dia"),
    estado: document.getElementById("estado"),
    ayuda: document.getElementById("ayuda-inicial"),
    lista: document.getElementById("lista"),
    verMas: document.getElementById("ver-mas"),
    sinResultados: document.getElementById("sin-resultados"),
    errorCarga: document.getElementById("error-carga"),
    pie: document.getElementById("pie-datos"),
    ciclo: document.getElementById("ciclo-encabezado"),
    aviso: document.getElementById("aviso-copiado")
  };

  var registros = [];
  var resultados = [];
  var mostrados = 0;

  /* ---------- Texto ---------- */

  // Quita acentos (Ñ → N incluida) y pasa a minúsculas.
  function normalizar(texto) {
    return String(texto || "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  /* ---------- Horario compacto ---------- */

  // Agrupa días con el mismo horario y salón:
  // [["L","07:00-08:00","L4"], ["M","07:00-08:00","L4"]] → "L-M 07:00-08:00 · Salón L4"
  function horarioCompacto(sesiones) {
    var bloques = [];
    var porLlave = {};
    sesiones.forEach(function (s) {
      var llave = s[1] + "|" + s[2];
      if (!porLlave[llave]) {
        porLlave[llave] = { dias: [], horario: s[1], salon: s[2] };
        bloques.push(porLlave[llave]);
      }
      if (porLlave[llave].dias.indexOf(s[0]) === -1) porLlave[llave].dias.push(s[0]);
    });
    bloques.forEach(function (b) {
      b.dias.sort(function (a, c) { return ORDEN_DIAS[a] - ORDEN_DIAS[c]; });
    });
    bloques.sort(function (a, b) {
      return (ORDEN_DIAS[a.dias[0]] - ORDEN_DIAS[b.dias[0]]) || a.horario.localeCompare(b.horario);
    });
    return bloques;
  }

  /* ---------- Preparación de datos ---------- */

  function preparar(datos) {
    var cuentaMateriaGrupo = {};
    registros = datos.grupos.map(function (g) {
      var materiaN = normalizar(g.materia);
      var maestroN = normalizar(g.maestro);
      var llaveDup = g.materia + "|" + g.grupo;
      cuentaMateriaGrupo[llaveDup] = (cuentaMateriaGrupo[llaveDup] || 0) + 1;
      return {
        g: g,
        materiaN: materiaN,
        maestroN: maestroN,
        palabras: (materiaN + " " + maestroN).split(" "),
        texto: " " + materiaN + " " + maestroN + " ",
        dias: g.sesiones.map(function (s) { return s[0]; }),
        bloques: horarioCompacto(g.sesiones),
        llaveDup: llaveDup
      };
    });
    registros.forEach(function (r) { r.duplicado = cuentaMateriaGrupo[r.llaveDup] > 1; });

    // Opciones del filtro de grupo
    var grupos = {};
    registros.forEach(function (r) { grupos[r.g.grupo] = true; });
    Object.keys(grupos)
      .sort(function (a, b) { return (parseFloat(a) - parseFloat(b)) || a.localeCompare(b); })
      .forEach(function (n) {
        var o = document.createElement("option");
        o.value = n; o.textContent = "Grupo " + n;
        el.grupo.appendChild(o);
      });

    if (datos.ciclo) el.ciclo.textContent = "Ciclo " + datos.ciclo;
    el.pie.textContent = "Datos del ciclo " + (datos.ciclo || "—") +
      " · actualizados el " + (datos.fecha || "—");
  }

  /* ---------- Búsqueda ---------- */

  // Devuelve una puntuación (> 0 si el registro coincide) o 0 si no coincide.
  function puntuar(r, consulta, palabras) {
    var total = 0;
    for (var i = 0; i < palabras.length; i++) {
      var p = palabras[i];
      var puntos = 0;

      if (/^\d+$/.test(p)) {
        // Números: grupo exacto o parte de la clave
        if (r.g.grupo === p || r.g.grupo === String(parseInt(p, 10))) puntos = 6;
        else if (p.length >= 3 && r.g.clave.indexOf(p) !== -1) puntos = r.g.clave === p ? 8 : 4;
        else if (r.palabras.indexOf(p) !== -1) puntos = 3;
      } else if (r.palabras.indexOf(p) !== -1) {
        puntos = 3; // palabra completa ("v" en "CONTABILIDAD V")
      } else if (r.texto.indexOf(" " + p) !== -1) {
        puntos = 2; // inicio de palabra ("disen" en "DISEÑO")
      } else if (p.length >= 2 && r.texto.indexOf(p) !== -1) {
        puntos = 1; // en medio de una palabra
      }

      if (!puntos) return 0; // todas las palabras deben aparecer
      total += puntos;
    }
    if (consulta.length > 2) {
      if (r.materiaN === consulta || r.maestroN === consulta) total += 20;
      else if (r.materiaN.indexOf(consulta) === 0) total += 12;
      else if ((" " + r.materiaN + " ").indexOf(" " + consulta + " ") !== -1) total += 10;
      else if (r.materiaN.indexOf(consulta) !== -1 || r.maestroN.indexOf(consulta) !== -1) total += 6;
    }
    return total;
  }

  function buscar() {
    var consulta = normalizar(el.busqueda.value);
    var grupo = el.grupo.value;
    var dia = el.dia.value;
    var hayFiltro = consulta || grupo || dia;

    el.limpiar.hidden = !el.busqueda.value;
    actualizarURL(el.busqueda.value);

    if (!hayFiltro) {
      resultados = [];
      el.lista.innerHTML = "";
      el.ayuda.hidden = false;
      el.sinResultados.hidden = true;
      el.verMas.hidden = true;
      el.estado.textContent = "";
      return;
    }

    var palabras = consulta ? consulta.split(" ") : [];
    resultados = [];
    registros.forEach(function (r) {
      if (grupo && r.g.grupo !== grupo) return;
      if (dia && r.dias.indexOf(dia) === -1) return;
      var puntos = palabras.length ? puntuar(r, consulta, palabras) : 1;
      if (puntos) resultados.push({ r: r, puntos: puntos });
    });
    resultados.sort(function (a, b) {
      return (b.puntos - a.puntos) ||
        a.r.g.materia.localeCompare(b.r.g.materia, "es") ||
        (parseFloat(a.r.g.grupo) - parseFloat(b.r.g.grupo)) ||
        a.r.g.maestro.localeCompare(b.r.g.maestro, "es");
    });

    el.ayuda.hidden = true;
    el.lista.innerHTML = "";
    mostrados = 0;

    if (!resultados.length) {
      el.sinResultados.hidden = false;
      el.verMas.hidden = true;
      el.estado.textContent = "Sin resultados.";
      return;
    }
    el.sinResultados.hidden = true;
    el.estado.textContent = resultados.length === 1
      ? "1 grupo encontrado"
      : resultados.length + " grupos encontrados";
    mostrarMas();
  }

  function mostrarMas() {
    var fragmento = document.createDocumentFragment();
    var hasta = Math.min(mostrados + POR_PAGINA, resultados.length);
    var primera = null;
    for (var i = mostrados; i < hasta; i++) {
      var t = crearTarjeta(resultados[i].r);
      if (!primera) primera = t;
      fragmento.appendChild(t);
    }
    var eraContinuacion = mostrados > 0;
    mostrados = hasta;
    el.lista.appendChild(fragmento);
    var faltan = resultados.length - mostrados;
    el.verMas.hidden = faltan <= 0;
    el.verMas.textContent = "Ver más resultados (" + faltan + " más)";
    if (eraContinuacion && primera) {
      // Lleva el foco a la primera tarjeta nueva (útil con teclado y lector de pantalla)
      primera.focus();
    }
  }

  /* ---------- Tarjetas ---------- */

  function crear(tag, clase, texto) {
    var n = document.createElement(tag);
    if (clase) n.className = clase;
    if (texto != null) n.textContent = texto;
    return n;
  }

  function campo(tipo, etiqueta, valor) {
    var c = crear("div", "campo campo--" + tipo);
    var id = "c" + Math.random().toString(36).slice(2, 9);
    var e = crear("span", "campo__etiqueta", etiqueta);
    var v = crear("p", "campo__valor", valor);
    v.id = id;
    var b = crear("button", "boton-copiar", "Copiar");
    b.type = "button";
    b.setAttribute("aria-label", "Copiar " + etiqueta.toLowerCase() + ": " + valor);
    b.addEventListener("click", function () { copiar(valor, b); });
    c.appendChild(e); c.appendChild(v); c.appendChild(b);
    return c;
  }

  function crearTarjeta(r) {
    var g = r.g;
    var t = crear("article", "tarjeta");
    t.tabIndex = -1;
    t.setAttribute("aria-label", g.materia + ", grupo " + g.grupo + ", " + g.maestro);

    t.appendChild(campo("materia", "Materia", g.materia));
    t.appendChild(campo("profesor", "Profesor", g.maestro || "Sin profesor asignado"));
    t.appendChild(campo("grupo", "Grupo", g.grupo));
    t.appendChild(crear("p", "tarjeta__clave", "Clave de la materia: " + g.clave));

    var h = crear("div", "horario");
    h.appendChild(crear("span", "horario__titulo", "Horario"));
    var ul = crear("ul");
    if (!r.bloques.length) {
      ul.appendChild(crear("li", null, "Sin horario registrado"));
    }
    r.bloques.forEach(function (b) {
      var li = crear("li");
      li.appendChild(crear("span", "horario__dias", b.dias.join("-")));
      li.appendChild(document.createTextNode(
        " " + b.horario + (b.salon ? " · Salón " + b.salon : "")));
      ul.appendChild(li);
    });
    h.appendChild(ul);
    t.appendChild(h);

    if (r.duplicado) {
      t.appendChild(crear("p", "nota-duplicado",
        "Hay más de un grupo con este número; verifica el profesor y el horario."));
    }
    return t;
  }

  /* ---------- Copiar ---------- */

  function copiarRespaldo(texto) {
    var area = document.createElement("textarea");
    area.value = texto;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, texto.length);
    var ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    document.body.removeChild(area);
    return ok;
  }

  var temporizador = null;
  function avisar(mensaje) {
    el.aviso.textContent = mensaje;
    el.aviso.classList.add("visible");
    clearTimeout(temporizador);
    temporizador = setTimeout(function () { el.aviso.classList.remove("visible"); }, 1800);
  }

  function copiar(texto, boton) {
    function exito() {
      avisar("¡Copiado!");
      boton.textContent = "¡Copiado!";
      boton.classList.add("copiado");
      setTimeout(function () {
        boton.textContent = "Copiar";
        boton.classList.remove("copiado");
      }, 1800);
    }
    function fallo() {
      if (copiarRespaldo(texto)) exito();
      else avisar("No se pudo copiar. Mantén presionado el texto para copiarlo.");
    }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(texto).then(exito, fallo);
    } else {
      fallo();
    }
  }

  /* ---------- URL (para compartir una búsqueda) ---------- */

  function actualizarURL(q) {
    if (!window.history || !history.replaceState) return;
    try {
      var url = new URL(window.location.href);
      if (q) url.searchParams.set("q", q); else url.searchParams.delete("q");
      history.replaceState(null, "", url.toString());
    } catch (e) { /* file:// u otros casos: no pasa nada */ }
  }

  /* ---------- Inicio ---------- */

  function iniciar(datos) {
    preparar(datos);
    el.busqueda.addEventListener("input", buscar);
    el.grupo.addEventListener("change", buscar);
    el.dia.addEventListener("change", buscar);
    el.verMas.addEventListener("click", mostrarMas);
    el.limpiar.addEventListener("click", function () {
      el.busqueda.value = "";
      buscar();
      el.busqueda.focus();
    });
    el.busqueda.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && el.busqueda.value) {
        el.busqueda.value = "";
        buscar();
      }
    });
    try {
      var q = new URL(window.location.href).searchParams.get("q");
      if (q) el.busqueda.value = q;
    } catch (e) { /* sin parámetros */ }
    buscar();
  }

  fetch("datos.json", { cache: "no-cache" })
    .then(function (resp) {
      if (!resp.ok) throw new Error("HTTP " + resp.status);
      return resp.json();
    })
    .then(iniciar)
    .catch(function (err) {
      el.ayuda.hidden = true;
      el.errorCarga.hidden = false;
      el.errorCarga.textContent = window.location.protocol === "file:"
        ? "No se pudieron cargar los datos porque la página se abrió con doble clic. " +
          "Para verla en tu computadora sigue el paso 1 del README (python -m http.server)."
        : "No se pudieron cargar los datos de los grupos. Intenta recargar la página.";
      if (window.console) console.error(err);
    });
})();
