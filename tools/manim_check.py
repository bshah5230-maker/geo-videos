"""15 — Manim test scene. Render with:
  manim -ql --format mp4 -o manim-check tools/manim_check.py ToolkitCheck
"""
from manim import Scene, Circle, Square, Create, Transform, FadeOut, ORANGE, BLUE

class ToolkitCheck(Scene):
    def construct(self):
        square = Square(color=BLUE).scale(1.5)
        circle = Circle(color=ORANGE).scale(1.5)
        self.play(Create(square))
        self.play(Transform(square, circle))
        self.play(FadeOut(square))
