import { NextRequest, NextResponse } from "next/server";
import { StudyOSRepository } from "@/data/storage";

export async function GET(request: NextRequest) {
  try {
    const userId = request.headers.get("x-user-id") || "default-user";
    const repo = new StudyOSRepository(userId);
    return NextResponse.json({
      success: true,
      data: {
        courses: repo.getCourses(),
        subjects: repo.getSubjects(),
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load courses" },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const userId = request.headers.get("x-user-id") || "default-user";
    const repo = new StudyOSRepository(userId);
    const body = await request.json();
    const { action, courseId, ...updates } = body;

    if (!courseId) {
      return NextResponse.json({ success: false, error: "Missing courseId" }, { status: 400 });
    }

    if (action === "select") {
      const courses = repo.selectCourseVariant(courseId);
      return NextResponse.json({ success: true, data: courses });
    }

    const updated = repo.updateCourse(courseId, updates);
    return NextResponse.json({ success: true, data: updated });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Failed to update course" },
      { status: 500 }
    );
  }
}
