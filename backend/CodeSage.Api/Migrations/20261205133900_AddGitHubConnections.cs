using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CodeSage.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddGitHubConnections : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "GitHubConnections",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    GitHubUserId = table.Column<string>(type: "text", nullable: false),
                    Login = table.Column<string>(type: "text", nullable: false),
                    Email = table.Column<string>(type: "text", nullable: false),
                    ProtectedAccessToken = table.Column<string>(type: "text", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_GitHubConnections", x => x.Id);
                    table.ForeignKey(
                        name: "FK_GitHubConnections_Users_OwnerId",
                        column: x => x.OwnerId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_GitHubConnections_OwnerId",
                table: "GitHubConnections",
                column: "OwnerId",
                unique: true);

            migrationBuilder.Sql("""
                INSERT INTO "GitHubConnections" ("Id", "OwnerId", "GitHubUserId", "Login", "Email", "ProtectedAccessToken", "CreatedAt", "UpdatedAt")
                SELECT "Id", "OwnerId", "ProviderUserId", "ProviderUserId", "Email", "ProtectedAccessToken", "CreatedAt", "UpdatedAt"
                FROM "ExternalLogins"
                WHERE "Provider" = 'GitHub' AND "ProtectedAccessToken" IS NOT NULL
                ON CONFLICT ("OwnerId") DO NOTHING;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "GitHubConnections");
        }
    }
}
