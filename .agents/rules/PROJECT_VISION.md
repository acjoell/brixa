
# Project Vision

## 1. Propósito

Brixa es un producto independiente, horizontal y de código abierto. Su CLI genera una base web segura, modular y personalizable para desarrollar productos reales de distintos dominios.

Investigar soluciones existentes antes de implementar componentes propios. Reutilizarlas e integrarlas cuando preserven las garantías requeridas y reduzcan el esfuerzo o el mantenimiento con dependencias proporcionadas (D-131).

El objetivo es reducir el tiempo dedicado a configurar proyectos nuevos sin imponer una plantilla monolítica, una arquitectura innecesariamente compleja o funcionalidades que el usuario no necesita.

El generador debe producir código real, funcional, comprensible y mantenible; no solamente carpetas vacías o ejemplos incompletos.

## 2. Problema que resuelve

Al iniciar un proyecto, los desarrolladores suelen repetir tareas como:

- Configurar el entorno y las herramientas de desarrollo.
- Organizar la estructura inicial del código.
- Configurar autenticación y autorización.
- Preparar validación, manejo de errores y pruebas.
- Integrar una base de datos.
- Configurar Docker y otros servicios opcionales.
- Aplicar criterios consistentes de seguridad y calidad.

El generador busca automatizar estas tareas sin obligar a todos los proyectos a utilizar exactamente las mismas capacidades.

## 3. Usuario objetivo

Desarrolladores que quieren iniciar aplicaciones web con una base técnica sólida y adaptable.

La herramienta debe ser accesible para desarrolladores que están aprendiendo, sin dejar de producir una estructura adecuada para proyectos profesionales.


## 4. Experiencia de uso

Durante v0.3.x la CLI mantiene un flujo interactivo único con preguntas condicionales, valores predeterminados razonables y un resumen antes de generar. El usuario selecciona modalidad, lenguaje y capacidades compatibles. Solo se solicita configuración pertinente, sin repetir preguntas ni separar modos simple y avanzado (D-130).


## 5. Tecnologías y capacidades potenciales

### Frontend

- React.
- Vite como herramienta de desarrollo y construcción.
- JavaScript o TypeScript, seleccionable por el usuario.

### Backend

- Node.js.
- Express.
- JavaScript o TypeScript, seleccionable por el usuario.

### Persistencia

- PostgreSQL.
- SQLite.
- Drizzle ORM (D-035).

La etapa de consolidación mantiene el stack actual y la paridad JavaScript/TypeScript. La prioridad es facilitar la construcción de aplicaciones mantenibles, sin ampliar el catálogo tecnológico por competencia con otros generadores.

## 5.1 Modalidades de generación

El usuario podrá elegir entre:

- Solo frontend.
- Solo backend.
- Aplicación completa con frontend y backend.

La persistencia se ofrecerá cuando se genere un backend y la integración con la base de datos seleccionada esté implementada y verificada.

La aplicación completa combinará componentes compatibles del frontend y backend.

El generador no debe presentar una modalidad como disponible hasta que pueda generar y verificar un proyecto funcional para ella.


## 6. Generación por capacidades

La clasificación de D-130 distingue qué recibe cada proyecto y qué debe elegir el usuario.

| Categoría | Tratamiento y alcance |
|---|---|
| A. Infraestructura base | Inherente al proyecto. Arquitectura, composición, organización modular, configuración, contratos compartidos, validación, tratamiento de errores y herramientas de desarrollo pertinentes. |
| B. Calidad intrínseca | Incorporar por defecto donde aplique seguridad, responsive, accesibilidad, rendimiento, HTML semántico, SEO técnico básico y consistencia visual y funcional. Sin preguntas individuales. |
| C. Capacidades opcionales | Según modalidad y dependencias. Persistencia, Auth, RBAC, i18n, Docker, OpenAPI y PWA cuentan con implementaciones. El SEO avanzado para contenido público tiene alcance futuro. Se posponen archivos e imágenes y multitenancy. |
| D. Configuración de capacidades | Preguntar solo cuando proceda por métodos de autenticación, modalidad de registro u otros ajustes de una capacidad elegida. El proveedor de almacenamiento solo aplicaría al retomar la investigación aplazada de archivos e imágenes. |

Estas categorías definen el tratamiento del producto. Consultar el [roadmap](ROADMAP.md#consolidación-v03x) para el trabajo pendiente y D-053 para la acreditación exacta. La verificación de calidad acompaña a cada capacidad.

Cada capacidad seleccionada debe producir una implementación coherente y funcional.

El generador debe:

- Incluir únicamente las dependencias necesarias.
- Crear solamente los archivos requeridos por las capacidades elegidas.
- Configurar correctamente las integraciones entre capacidades.
- Evitar archivos vacíos, funciones ficticias y código que no tenga utilidad.
- Informar de las limitaciones conocidas.
- Rechazar combinaciones incompatibles cuando no exista una integración válida.

No debe incluir una funcionalidad solo porque sea habitual en otros proyectos.

## 7. Principios de diseño técnico

### Simplicidad con criterio

La solución más sencilla que satisfaga los requisitos debe ser la preferida, siempre que cumpla los criterios de seguridad, calidad y mantenibilidad.

### Arquitectura pragmática

Se aplicarán principios de separación de responsabilidades y dirección clara de dependencias.

No se crearán capas, interfaces, fábricas o abstracciones sin una necesidad concreta.

### Seguridad desde el diseño

Las capacidades relacionadas con autenticación, autorización y aislamiento de datos deben tener requisitos de seguridad explícitos y pruebas apropiadas.

### Legibilidad

El código generado debe resultar comprensible para otro desarrollador sin depender de explicaciones del autor original.

### Consistencia

Los proyectos generados deben seguir convenciones coherentes en nombres, estructura, errores, validaciones, pruebas y documentación.

### Configuración explícita

Las decisiones importantes deben ser visibles y comprensibles. Se evitarán comportamientos implícitos que puedan generar riesgos o confusión.


## 8. Alcance inicial: MVP

El MVP se centrará en una CLI interactiva con modo simple que permita generar proyectos nuevos.

El usuario podrá seleccionar:

- Solo frontend, solo backend o aplicación completa.
- JavaScript o TypeScript.
- Las capacidades que estén implementadas y sean compatibles con la modalidad seleccionada.

La primera versión debe priorizar un conjunto limitado de combinaciones que puedan generarse, instalarse, ejecutarse y verificarse correctamente.

La generación de backend con persistencia dependerá de que la integración seleccionada haya sido validada mediante una prueba técnica y pruebas automatizadas.

Las siguientes capacidades quedan fuera del alcance inicial y se incorporarán posteriormente:

- Modo avanzado.
- Autenticación.
- RBAC.
- Multitenancy.
- Frameworks adicionales, como Next.js.
- Bases de datos y combinaciones que no hayan sido verificadas.

La lista anterior no impide diseñar el generador para facilitar futuras ampliaciones. Sin embargo, no se deben implementar anticipadamente abstracciones complejas para funcionalidades que todavía no forman parte del alcance.

La primera versión debe demostrar que el proceso de selección, composición, generación y ejecución funciona de principio a fin.

La primera versión pública (`0.1.0`) incluye además Docker y Docker Compose, documentación de API e internacionalización, como capacidades opcionales (D-044). Auth y RBAC de aplicación están disponibles en v0.3.0. Multitenancy permanece pospuesta (D-128 y D-133).


## 9. Criterios de éxito

El generador debería:

- Producir proyectos que puedan instalarse y ejecutarse siguiendo sus instrucciones.
- Generar código funcional para las capacidades seleccionadas.
- Evitar incluir capacidades no solicitadas.
- Mantener una estructura fácil de comprender.
- Incorporar controles de seguridad apropiados para cada capacidad.
- Ejecutar las verificaciones disponibles antes de declarar una generación como válida.
- Explicar qué se generó, qué configuración requiere el usuario y qué limitaciones existen.


## 10. Seguimiento de decisiones

El nombre Brixa y Drizzle ORM están definidos. T-015 conserva el bloqueo externo de publicación en npm. Mantener actualizadas versiones, herramientas y variantes acreditadas conforme a D-053 y al seguimiento posterior al MVP.


- Licencia: AGPL-3.0 con concesión sobre el código generado (D-042, provisional). Revisión legal recomendada.
- Contribuciones: DCO sin CLA (D-043, temporal).

Las decisiones confirmadas y propuestas deben mantenerse registradas en `DECISIONS.md`.
