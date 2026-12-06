# Visión de producto

Project Manager es un espacio privado para convertir el alcance de un proyecto en entregables
verificables. Puede servir para abrir un centro comunitario, organizar un curso, implantar un
servicio o desarrollar un videojuego sin imponer la terminología ni el proceso de un sector.

## Del alcance al trabajo verificable

Un WBS (estructura de desglose del trabajo) organiza lo que hay que entregar y cómo comprobarlo.
Cada proyecto nuevo empieza vacío. Sus responsables eligen las ramas, los nombres y las categorías
de sus referencias. Los cuatro niveles indican profundidad, no un tipo de trabajo obligatorio.
Por ejemplo, en un proyecto de software la rama «Modelo de datos» puede contener el entregable
«Diagrama de datos y especificación de las tablas» y sus criterios de aceptación.

Árbol, diagrama y tabla muestran el mismo WBS. No son copias ni etapas distintas. El historial
permite revisar cambios de alcance; archivar una rama la retira de la vista activa sin borrarla.

## Alcance actual

La V0.1.1 establece proyectos, WBS, referencias, historial e intercambio de datos. La V0.1.2
añade el Roadmap para organizar objetivos, hitos y entregables por fases, sin exigir fechas.
El WBS sigue siendo el alcance; el Roadmap planifica cuándo conviene alcanzar sus hitos.
Los vínculos son opcionales y por UUID. El modo local y Supabase no mezclan sus datos.

La V0.1.3 añade Backlog: las tareas tienen identidad operativa, responsable y estado propios y
pueden referenciar elementos WBS e hitos del Roadmap por UUID. Completar tareas no cambia el
avance de los hitos. Las futuras vistas de ejecución usarán esas mismas tareas, no una copia.
El [roadmap](ROADMAP.md) distingue lo actual de las ideas futuras.
