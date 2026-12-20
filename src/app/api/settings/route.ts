import { NextRequest, NextResponse } from "next/server";
import { StudyOSRepository } from "@/data/storage";

export async function GET(request: NextRequest) {
  try {
    const userId = request.headers.get("x-user-id") || "default-user";
    const repo = new StudyOSRepository(userId);
    return NextResponse.json({
      success: true,
      data: {
        profile: repo.getProfile(),
        timeBlocks: repo.getTimeBlocks(),
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load settings" },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const userId = request.headers.get("x-user-id") || "default-user";
    const repo = new StudyOSRepository(userId);
    const body = await request.json();
    const { timeBlocks, profile } = body;

    let nextTimeBlocks = repo.getTimeBlocks();
    if (timeBlocks) {
      nextTimeBlocks = repo.updateTimeBlocks(timeBlocks);
    }
    let nextProfile = repo.getProfile();
    if (profile) {
      nextProfile = repo.updateProfile(profile);
    }

    return NextResponse.json({
      success: true,
      data: { profile: nextProfile, timeBlocks: nextTimeBlocks },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Failed to update settings" },
      { status: 500 }
    );
  }
}
