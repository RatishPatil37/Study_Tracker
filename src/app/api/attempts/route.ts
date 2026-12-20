import { NextRequest, NextResponse } from "next/server";
import { StudyOSRepository } from "@/data/storage";

export async function GET(request: NextRequest) {
  try {
    const userId = request.headers.get("x-user-id") || "default-user";
    const repo = new StudyOSRepository(userId);
    return NextResponse.json({
      success: true,
      data: repo.getQuestionAttempts(),
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load attempts" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const userId = request.headers.get("x-user-id") || "default-user";
    const repo = new StudyOSRepository(userId);
    const body = await request.json();

    if (body.action === "to_revision") {
      const { attemptId, errorCategory, dueLocalDate, timeBucket, estimatedMinutes, correctionNotes } = body;
      if (!attemptId) {
        return NextResponse.json({ success: false, error: "Missing attemptId" }, { status: 400 });
      }
      const res = repo.createRevisionFromAttempt(attemptId, {
        errorCategory,
        dueLocalDate,
        timeBucket,
        estimatedMinutes,
        correctionNotes,
      });
      return NextResponse.json({ success: true, data: res });
    }

    const { createRevisionTask, errorCategory, ...attemptData } = body;
    const created = repo.recordAttempt(attemptData);

    let revisionResult = null;
    if (createRevisionTask && created.result !== "correct") {
      revisionResult = repo.createRevisionFromAttempt(created.id, {
        errorCategory: errorCategory || "conceptual",
      });
    }

    return NextResponse.json({
      success: true,
      data: created,
      revision: revisionResult,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Failed to record attempt" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const userId = request.headers.get("x-user-id") || "default-user";
    const repo = new StudyOSRepository(userId);
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json({ success: false, error: "Missing attempt id" }, { status: 400 });
    }
    repo.deleteAttempt(id);
    return NextResponse.json({ success: true, message: `Attempt ${id} deleted` });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Failed to delete attempt" },
      { status: 500 }
    );
  }
}
