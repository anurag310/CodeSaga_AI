using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CodeSage.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddChatConversations : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "ChatConversations",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    RepositoryId = table.Column<Guid>(type: "uuid", nullable: false),
                    ThreadId = table.Column<string>(type: "text", nullable: false),
                    Title = table.Column<string>(type: "text", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ChatConversations", x => x.Id);
                    table.ForeignKey(
                        name: "FK_ChatConversations_Repositories_RepositoryId",
                        column: x => x.RepositoryId,
                        principalTable: "Repositories",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_ChatConversations_RepositoryId_ThreadId",
                table: "ChatConversations",
                columns: new[] { "RepositoryId", "ThreadId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_ChatConversations_RepositoryId_UpdatedAt",
                table: "ChatConversations",
                columns: new[] { "RepositoryId", "UpdatedAt" });

            migrationBuilder.Sql("""
                INSERT INTO "ChatConversations" ("Id", "RepositoryId", "ThreadId", "Title", "CreatedAt", "UpdatedAt")
                SELECT gen_random_uuid(), messages."RepositoryId", messages."ThreadId",
                       COALESCE((
                           SELECT LEFT(first_message."Content", 80)
                           FROM "ChatMessages" AS first_message
                           WHERE first_message."RepositoryId" = messages."RepositoryId"
                             AND first_message."ThreadId" = messages."ThreadId"
                             AND first_message."Role" = 'user'
                           ORDER BY first_message."CreatedAt"
                           LIMIT 1
                       ), 'New conversation'),
                       MIN(messages."CreatedAt"), MAX(messages."CreatedAt")
                FROM "ChatMessages" AS messages
                GROUP BY messages."RepositoryId", messages."ThreadId";
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "ChatConversations");
        }
    }
}
